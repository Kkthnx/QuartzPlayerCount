// The refresh loop for one game page at a time. Timers, the clock, the fetch
// and the visibility check are injected so node can drive it with fakes.
// A generation counter makes sure a late answer for an old game is dropped
// and that only the newest start() owns a timer.

import { nextDelay, type Sample } from './logic';
import { parseResult } from './result';

export type StatState = {
	status: 'loading' | 'ok' | 'error';
	count: number | null;
	samples: Sample[];
	// Milliseconds since the epoch of the last good count, null if none yet.
	lastGood: number | null;
	error: string | null;
};

export type LoopDeps = {
	fetchCount: (appId: number) => Promise<unknown>;
	now: () => number;
	setTimer: (fn: () => void, ms: number) => unknown;
	clearTimer: (handle: unknown) => void;
	isHidden: () => boolean;
	// Seconds between refreshes. Read on every schedule so a setting change applies.
	intervalSeconds: () => number;
	onState: (appId: number, state: StatState) => void;
};

export const MIN_INTERVAL_SECONDS = 30;
// The Lua host runs calls one after another, so every fetch from a game the
// user only flicked past would make the page they stop on wait behind it.
export const START_DELAY_MS = 300;

export function createLoop(deps: LoopDeps) {
	let gen = 0;
	let appId: number | null = null;
	let timer: unknown = null;
	let inflight = false;
	let failures = 0;
	let lastAttempt: number | null = null;
	let state: StatState = blank();

	function blank(): StatState {
		return { status: 'loading', count: null, samples: [], lastGood: null, error: null };
	}

	function delayMs(): number {
		const base = Math.max(MIN_INTERVAL_SECONDS, deps.intervalSeconds() || 0);
		// The first failure retries after the normal wait, later ones step up.
		return nextDelay(Math.max(0, failures - 1), base) * 1000;
	}

	function clear() {
		if (timer !== null) deps.clearTimer(timer);
		timer = null;
	}

	function schedule(ms: number, myGen: number) {
		clear();
		if (deps.isHidden()) return;
		timer = deps.setTimer(() => {
			timer = null;
			void tick(myGen);
		}, ms);
	}

	async function tick(myGen: number) {
		if (myGen !== gen || appId === null || inflight) return;
		const id = appId;
		inflight = true;
		lastAttempt = deps.now();
		let parsed;
		try {
			parsed = parseResult(await deps.fetchCount(id));
		} catch (e) {
			parsed = { count: null, samples: [] as Sample[], error: e instanceof Error ? e.message : 'request failed' };
		}
		if (myGen !== gen) return; // a newer start() or stop() owns the state now
		inflight = false;
		if (parsed.count !== null) {
			failures = 0;
			state = { status: 'ok', count: parsed.count, samples: parsed.samples, lastGood: deps.now(), error: null };
		} else {
			failures++;
			state = {
				status: 'error',
				count: state.count,
				samples: parsed.samples.length ? parsed.samples : state.samples,
				lastGood: state.lastGood,
				error: parsed.error,
			};
		}
		deps.onState(id, state);
		schedule(delayMs(), myGen);
	}

	return {
		start(id: number) {
			gen++;
			clear();
			appId = id;
			inflight = false;
			failures = 0;
			lastAttempt = null;
			state = blank();
			deps.onState(id, state);
			schedule(START_DELAY_MS, gen);
		},
		stop() {
			gen++;
			clear();
			appId = null;
			inflight = false;
		},
		// Called after the interval setting changes. Moves a waiting timer to the
		// new delay, counted from the last attempt, so a shorter interval can fire
		// at once and a longer one waits longer. There is never more than one
		// timer. The failure count is kept, so a backoff in progress continues with
		// the new base. A fetch in flight or a paused loop picks the new interval
		// up by itself when it schedules next.
		reschedule() {
			if (appId === null || inflight || timer === null || lastAttempt === null) return;
			schedule(Math.max(0, lastAttempt + delayMs() - deps.now()), gen);
		},
		// Pausing stops the timer. Resuming fetches at once when the last try is
		// older than the current delay, otherwise waits out the remainder.
		setHidden(hidden: boolean) {
			if (appId === null) return;
			if (hidden) {
				clear();
				return;
			}
			if (inflight || timer !== null) return;
			const wait = lastAttempt === null ? 0 : Math.max(0, lastAttempt + delayMs() - deps.now());
			if (wait === 0) void tick(gen);
			else schedule(wait, gen);
		},
	};
}
