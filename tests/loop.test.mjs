import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoop, START_DELAY_MS } from '../frontend/loop.ts';

// Fake clock and timers. advance() runs due timers in order and lets the
// promises they start settle.
function harness({ interval = 60, hidden = false } = {}) {
	let now = 1_000_000;
	let nextId = 1;
	const timers = new Map();
	const calls = [];
	const states = [];
	const env = { hidden, responses: [], interval };
	const loop = createLoop({
		fetchCount: (id) => {
			calls.push(id);
			const r = env.responses.shift();
			return typeof r === 'function' ? r(id) : Promise.resolve(r ?? '{"count":1,"samples":[]}');
		},
		now: () => now,
		setTimer: (fn, ms) => {
			const id = nextId++;
			timers.set(id, { at: now + ms, fn });
			return id;
		},
		clearTimer: (id) => timers.delete(id),
		isHidden: () => env.hidden,
		intervalSeconds: () => env.interval,
		onState: (id, s) => states.push([id, s]),
	});
	const flush = async () => {
		for (let i = 0; i < 10; i++) await Promise.resolve();
	};
	const advance = async (ms) => {
		const end = now + ms;
		for (;;) {
			let best = null;
			for (const [id, t] of timers) if (t.at <= end && (!best || t.at < best[1].at)) best = [id, t];
			if (!best) break;
			now = best[1].at;
			timers.delete(best[0]);
			best[1].fn();
			await flush();
		}
		now = end;
	};
	return { loop, calls, states, timers, env, flush, advance };
}

const ok = (n) => `{"count":${n},"samples":[{"n":${n},"t":1}]}`;
const fail = '{"error":"http 503","samples":{}}';

test('start fetches after a short delay and then every interval', async () => {
	const h = harness();
	h.env.responses.push(ok(5), ok(6));
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	assert.deepEqual(h.calls, [730]);
	assert.equal(h.states.at(-1)[1].count, 5);
	await h.advance(59_000);
	assert.equal(h.calls.length, 1);
	await h.advance(1_000);
	assert.equal(h.calls.length, 2);
	assert.equal(h.states.at(-1)[1].count, 6);
});

test('the interval has a 30 second floor', async () => {
	const h = harness({ interval: 5 });
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	await h.advance(29_000);
	assert.equal(h.calls.length, 1);
	await h.advance(1_000);
	assert.equal(h.calls.length, 2);
});

test('failures back off 60, 120, 300, 600 and then stay at 600, success resets', async () => {
	const h = harness();
	h.env.responses.push(fail, fail, fail, fail, fail, fail, ok(9));
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	const waits = [];
	for (let i = 0; i < 5; i++) {
		const before = h.calls.length;
		let t = 0;
		while (h.calls.length === before) {
			await h.advance(10_000);
			t += 10;
			if (t > 700) throw new Error('no fetch');
		}
		waits.push(t);
	}
	assert.deepEqual(waits, [60, 120, 300, 600, 600]);
	// the 7th response is a success, after it the wait is back to 60
	await h.advance(600_000);
	assert.equal(h.calls.length, 7);
	assert.equal(h.states.at(-1)[1].status, 'ok');
	await h.advance(59_000);
	assert.equal(h.calls.length, 7);
	await h.advance(1_000);
	assert.equal(h.calls.length, 8);
});

test('a failure keeps the last good time and count, status error', async () => {
	const h = harness();
	h.env.responses.push(ok(12), fail);
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	const goodAt = h.states.at(-1)[1].lastGood;
	await h.advance(60_000);
	const s = h.states.at(-1)[1];
	assert.equal(s.status, 'error');
	assert.equal(s.lastGood, goodAt);
	assert.equal(s.error, 'http 503');
	assert.equal(s.samples.length, 1, 'samples from the last good answer are kept');
});

test('a rejected fetch counts as a failure and does not throw', async () => {
	const h = harness();
	h.env.responses.push(() => Promise.reject(new Error('boom')));
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	assert.equal(h.states.at(-1)[1].status, 'error');
	assert.equal(h.states.at(-1)[1].error, 'boom');
});

test('a late answer for an old game is dropped', async () => {
	const h = harness();
	let release;
	h.env.responses.push(() => new Promise((r) => (release = r)), ok(222));
	h.loop.start(111);
	await h.advance(START_DELAY_MS);
	h.loop.start(222);
	await h.advance(START_DELAY_MS);
	assert.equal(h.states.at(-1)[0], 222);
	assert.equal(h.states.at(-1)[1].count, 222);
	const seen = h.states.length;
	release(ok(111));
	await h.flush();
	assert.equal(h.states.length, seen, 'old answer produced no state');
	assert.equal(h.timers.size, 1, 'one timer, owned by the new game');
});

test('starting a new game resets backoff and the old timer never fires', async () => {
	const h = harness();
	h.env.responses.push(fail, ok(3));
	h.loop.start(1);
	await h.advance(START_DELAY_MS);
	h.loop.start(2);
	await h.advance(START_DELAY_MS);
	assert.equal(h.timers.size, 1);
	await h.advance(61_000);
	assert.deepEqual(h.calls, [1, 2, 2]);
});

test('stop clears the timer and drops an in flight answer', async () => {
	const h = harness();
	let release;
	h.env.responses.push(() => new Promise((r) => (release = r)));
	h.loop.start(1);
	await h.advance(START_DELAY_MS);
	h.loop.stop();
	release(ok(1));
	await h.flush();
	assert.equal(h.states.length, 1, 'only the initial loading state');
	assert.equal(h.timers.size, 0);
	await h.advance(600_000);
	assert.equal(h.calls.length, 1);
});

test('flicking through games fetches only for the one the user stops on', async () => {
	const h = harness();
	for (let id = 1; id <= 10; id++) {
		h.loop.start(id);
		await h.advance(START_DELAY_MS - 100);
	}
	assert.equal(h.calls.length, 0, 'nothing fetched while the user keeps moving');
	assert.equal(h.timers.size, 1, 'one pending start');
	await h.advance(100);
	assert.deepEqual(h.calls, [10]);
});

test('stop before the first fetch cancels it', async () => {
	const h = harness();
	h.loop.start(1);
	h.loop.stop();
	assert.equal(h.timers.size, 0);
	await h.advance(START_DELAY_MS * 4);
	assert.equal(h.calls.length, 0);
});

test('hidden pauses, shown resumes at once when the last try is old', async () => {
	const h = harness();
	h.loop.start(1);
	await h.advance(START_DELAY_MS);
	h.env.hidden = true;
	h.loop.setHidden(true);
	assert.equal(h.timers.size, 0);
	await h.advance(300_000);
	assert.equal(h.calls.length, 1);
	h.env.hidden = false;
	h.loop.setHidden(false);
	await h.flush();
	assert.equal(h.calls.length, 2);
	assert.equal(h.timers.size, 1);
});

test('shown again soon after the last try waits out the remainder', async () => {
	const h = harness();
	h.loop.start(1);
	await h.advance(START_DELAY_MS);
	h.env.hidden = true;
	h.loop.setHidden(true);
	await h.advance(20_000);
	h.env.hidden = false;
	h.loop.setHidden(false);
	await h.flush();
	assert.equal(h.calls.length, 1);
	await h.advance(39_000);
	assert.equal(h.calls.length, 1);
	await h.advance(1_000);
	assert.equal(h.calls.length, 2);
});

test('starting while hidden fetches nothing until shown', async () => {
	const h = harness({ hidden: true });
	h.loop.start(1);
	await h.advance(START_DELAY_MS);
	assert.equal(h.calls.length, 0);
	h.env.hidden = false;
	h.loop.setHidden(false);
	await h.flush();
	assert.equal(h.calls.length, 1);
});

test('a longer interval moves the waiting timer and keeps a single timer', async () => {
	const h = harness();
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	await h.advance(20_000);
	h.env.interval = 300;
	h.loop.reschedule();
	assert.equal(h.timers.size, 1);
	await h.advance(279_000);
	assert.equal(h.calls.length, 1);
	await h.advance(1_000);
	assert.equal(h.calls.length, 2);
});

test('a shorter interval fires when the new delay has already passed', async () => {
	const h = harness({ interval: 300 });
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	await h.advance(100_000);
	h.env.interval = 30;
	h.loop.reschedule();
	assert.equal(h.timers.size, 1);
	await h.advance(0);
	assert.equal(h.calls.length, 2);
	await h.advance(29_000);
	assert.equal(h.calls.length, 2);
	await h.advance(1_000);
	assert.equal(h.calls.length, 3);
});

test('reschedule keeps the failure count and uses the new base', async () => {
	const h = harness();
	h.env.responses.push(fail, fail);
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	await h.advance(60_000); // second failure, next wait is 2 x base
	assert.equal(h.calls.length, 2);
	h.env.interval = 30;
	h.loop.reschedule();
	await h.advance(59_000);
	assert.equal(h.calls.length, 2);
	await h.advance(1_000);
	assert.equal(h.calls.length, 3);
});

test('reschedule while hidden, stopped or in flight does not create a timer', async () => {
	const h = harness();
	h.loop.reschedule();
	assert.equal(h.timers.size, 0);
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	h.env.hidden = true;
	h.loop.setHidden(true);
	h.env.interval = 30;
	h.loop.reschedule();
	assert.equal(h.timers.size, 0);
	h.loop.stop();
	h.loop.reschedule();
	assert.equal(h.timers.size, 0);
});

test('the changed interval applies to the schedule after a fetch in flight', async () => {
	const h = harness();
	let release;
	h.env.responses.push(() => new Promise((r) => (release = r)));
	h.loop.start(730);
	await h.advance(START_DELAY_MS);
	h.env.interval = 120;
	h.loop.reschedule();
	assert.equal(h.timers.size, 0);
	release(ok(3));
	await h.flush();
	assert.equal(h.timers.size, 1);
	await h.advance(119_000);
	assert.equal(h.calls.length, 1);
	await h.advance(1_000);
	assert.equal(h.calls.length, 2);
});
