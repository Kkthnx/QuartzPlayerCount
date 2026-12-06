// Pure rules for the player count stat. No DOM, no clock, no host imports,
// so node can run these directly in tests.

export type Sample = { t: number; n: number };

const MAX_APP_ID = 2147483647;
const BACKOFF_STEPS = [1, 2, 5, 10];
const DAY_SECONDS = 86400;
const TREND_TARGET_AGE = 3600;
const TREND_MIN_AGE = 3000;
const TREND_MAX_AGE = 4200;
const TREND_MIN_CHANGE = 0.01;

export function isValidAppId(id: unknown): id is number {
	return typeof id === 'number' && Number.isInteger(id) && id >= 1 && id <= MAX_APP_ID;
}

// Delay in seconds before the next try after `failures` failures in a row.
export function nextDelay(failures: number, base: number): number {
	const f = Number.isFinite(failures) ? Math.max(0, Math.floor(failures)) : 0;
	return base * BACKOFF_STEPS[Math.min(f, BACKOFF_STEPS.length - 1)];
}

// Compares the newest sample with the one nearest one hour old. Samples may
// be unsorted, and samples after `now` are ignored.
export function trendOf(samples: Sample[], now: number): 'up' | 'down' | null {
	let latest: Sample | null = null;
	let old: Sample | null = null;
	let oldDist = Infinity;
	for (const s of samples) {
		const age = now - s.t;
		if (age < 0) continue;
		if (latest === null || s.t > latest.t) latest = s;
		if (age >= TREND_MIN_AGE && age <= TREND_MAX_AGE) {
			const dist = Math.abs(age - TREND_TARGET_AGE);
			if (dist < oldDist) {
				old = s;
				oldDist = dist;
			}
		}
	}
	if (latest === null || old === null || latest === old) return null;
	if (old.n === 0) return latest.n > 0 ? 'up' : null;
	const change = (latest.n - old.n) / old.n;
	if (change >= TREND_MIN_CHANGE) return 'up';
	if (change <= -TREND_MIN_CHANGE) return 'down';
	return null;
}

// Highest count in the last 24 hours, or null when nothing falls in range.
export function peakOf(samples: Sample[], now: number): number | null {
	let peak: number | null = null;
	for (const s of samples) {
		const age = now - s.t;
		if (age < 0 || age > DAY_SECONDS) continue;
		if (peak === null || s.n > peak) peak = s.n;
	}
	return peak;
}

export function formatCount(n: number, locale: string): string {
	try {
		return new Intl.NumberFormat(locale).format(n);
	} catch {
		return new Intl.NumberFormat('en-US').format(n);
	}
}

// The app id of a library game page route, or null for any other route and
// for ids the plugin must not look up, such as non-Steam shortcuts.
export function appIdFromPath(path: unknown): number | null {
	if (typeof path !== 'string') return null;
	const m = /^\/library\/app\/(\d{1,10})(?:\/|$)/.exec(path);
	if (!m) return null;
	const id = Number(m[1]);
	return isValidAppId(id) ? id : null;
}
