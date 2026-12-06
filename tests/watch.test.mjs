import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPageWatch } from '../frontend/watch.ts';

function fakeHistory(path) {
	const h = {
		location: { pathname: path },
		listeners: new Set(),
		listen(cb) {
			h.listeners.add(cb);
			return () => h.listeners.delete(cb);
		},
		push(p) {
			h.location = { pathname: p };
			for (const cb of [...h.listeners]) cb(h.location, 'PUSH');
		},
	};
	return h;
}

function harness() {
	const env = { main: null, signal: null, timers: new Map(), nextId: 1, events: [], unsub: 0 };
	const stop = createPageWatch({
		getMain: () => env.main,
		subscribe: (cb) => {
			env.signal = cb;
			return () => {
				env.unsub++;
				env.signal = null;
			};
		},
		setTimer: (fn, ms) => {
			const id = env.nextId++;
			env.timers.set(id, { fn, ms });
			return id;
		},
		clearTimer: (id) => env.timers.delete(id),
		onWindow: (d) => env.events.push(['window', d && d.name]),
		onApp: (a) => env.events.push(['app', a]),
	});
	env.stop = stop;
	env.fire = () => {
		const [id, t] = [...env.timers][0];
		env.timers.delete(id);
		t.fn();
	};
	return env;
}

test('attaches to the current window and reports its route', () => {
	const e = harness();
	// no window yet
	assert.equal(e.timers.size, 1);
	const h = fakeHistory('/library/app/730');
	e.main = { document: { name: 'A' }, history: h };
	e.signal();
	assert.deepEqual(e.events, [['window', 'A'], ['app', 730]]);
	assert.equal(e.timers.size, 0, 'retry timer cleared once attached');
	h.push('/library/app/440');
	h.push('/library/app/440');
	assert.deepEqual(e.events.slice(2), [['app', 440]]);
});

test('retry keeps going with a growing wait and never gives up', () => {
	const e = harness();
	const waits = [];
	for (let i = 0; i < 12; i++) {
		waits.push([...e.timers.values()][0].ms);
		e.fire();
	}
	assert.deepEqual(waits.slice(0, 6), [500, 1000, 2000, 4000, 8000, 16000]);
	assert.equal(Math.max(...waits), 30000);
	assert.equal(e.timers.size, 1, 'still waiting');
	e.main = { document: { name: 'A' }, history: fakeHistory('/library/home') };
	e.fire();
	assert.equal(e.events[0][0], 'window');
	assert.equal(e.timers.size, 0);
});

test('a recreated window is re-attached and the old listener is removed', () => {
	const e = harness();
	const h1 = fakeHistory('/library/app/730');
	e.main = { document: { name: 'A' }, history: h1 };
	e.signal();
	e.main = null; // window destroyed
	e.signal();
	assert.deepEqual(e.events.slice(2), [['window', null], ['app', null]]);
	assert.equal(h1.listeners.size, 0);
	assert.equal(e.timers.size, 1, 'looks for the new window');
	const h2 = fakeHistory('/library/app/730');
	e.main = { document: { name: 'B' }, history: h2 };
	e.signal();
	// same app id again is reported because it is a new window
	assert.deepEqual(e.events.slice(4), [['window', 'B'], ['app', 730]]);
	h1.push('/library/app/1');
	assert.equal(e.events.length, 6, 'dead window events are ignored');
	h2.push('/library/app/2');
	assert.deepEqual(e.events.at(-1), ['app', 2]);
});

test('replacing the window object without a gap re-attaches too', () => {
	const e = harness();
	const h1 = fakeHistory('/library/app/5');
	e.main = { document: { name: 'A' }, history: h1 };
	e.signal();
	const h2 = fakeHistory('/library/home');
	e.main = { document: { name: 'B' }, history: h2 };
	e.signal();
	assert.equal(h1.listeners.size, 0);
	assert.deepEqual(e.events.slice(2), [['window', 'B'], ['app', null]]);
});

test('an unchanged window on a signal does nothing', () => {
	const e = harness();
	e.main = { document: { name: 'A' }, history: fakeHistory('/library/app/5') };
	e.signal();
	const n = e.events.length;
	e.signal();
	e.signal();
	assert.equal(e.events.length, n);
});

test('stop removes the listener, the subscription and the timer', () => {
	const e = harness();
	const h = fakeHistory('/library/app/5');
	e.main = { document: { name: 'A' }, history: h };
	e.signal();
	e.stop();
	assert.equal(h.listeners.size, 0);
	assert.equal(e.unsub, 1);
	assert.equal(e.timers.size, 0);
	const e2 = harness();
	e2.stop();
	assert.equal(e2.timers.size, 0);
});
