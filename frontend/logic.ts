// Pure rules for the player count stat. No DOM, no clock, no host imports,
// so node can run these directly in tests.

export type Sample = { t: number; n: number };

const MAX_APP_ID = 2147483647;
const BACKOFF_STEPS = [1, 2, 5, 10];
// Retries never wait longer than this, unless the chosen interval is longer.
const BACKOFF_CAP_SECONDS = 600;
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
	return Math.min(base * BACKOFF_STEPS[Math.min(f, BACKOFF_STEPS.length - 1)], Math.max(BACKOFF_CAP_SECONDS, base));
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

// A count counts as live when it arrived within two refresh intervals. The
// newest stored sample is not used for this because the backend keeps one
// sample per five minutes and only updates its value in between.
export function isFresh(lastGoodMs: number | null, nowMs: number, intervalSeconds: number): boolean {
	if (lastGoodMs === null || !Number.isFinite(lastGoodMs) || !Number.isFinite(nowMs)) return false;
	const age = nowMs - lastGoodMs;
	return age >= 0 && age <= 2 * Math.max(1, intervalSeconds) * 1000;
}

// Samples inside the last 24 hours, oldest first. Anything dated after
// `now` is ignored.
export function windowSamples(samples: Sample[], now: number): Sample[] {
	return samples
		.filter((s) => now - s.t >= 0 && now - s.t <= DAY_SECONDS)
		.sort((a, b) => a.t - b.t);
}

export type Point = { x: number; y: number };

// Points for the 24 hour line. The x axis is always the full 24 hours with
// "now" on the right, so a short history sits at the right edge instead of
// being stretched. Fewer than two samples gives no points.
export function sparklinePoints(samples: Sample[], now: number, width: number, height: number, pad = 2): Point[] {
	const s = windowSamples(samples, now);
	if (s.length < 2) return [];
	let lo = Infinity;
	let hi = -Infinity;
	for (const p of s) {
		if (p.n < lo) lo = p.n;
		if (p.n > hi) hi = p.n;
	}
	const innerW = Math.max(0, width - pad * 2);
	const innerH = Math.max(0, height - pad * 2);
	const r1 = (v: number) => Math.round(v * 10) / 10;
	return s.map((p) => ({
		x: r1(pad + (1 - (now - p.t) / DAY_SECONDS) * innerW),
		y: r1(hi === lo ? height / 2 : pad + (1 - (p.n - lo) / (hi - lo)) * innerH),
	}));
}

export function sparklinePath(samples: Sample[], now: number, width: number, height: number, pad = 2): string {
	return sparklinePoints(samples, now, width, height, pad)
		.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`)
		.join('');
}

// "now", "12 seconds ago", "3 minutes ago", "2 hours ago" in the given locale.
export function relativeTime(ageSeconds: number, locale: string): string {
	const age = Number.isFinite(ageSeconds) ? Math.max(0, Math.floor(ageSeconds)) : 0;
	let value = 0;
	let unit: Intl.RelativeTimeFormatUnit = 'second';
	if (age >= 3600) {
		value = Math.floor(age / 3600);
		unit = 'hour';
	} else if (age >= 60) {
		value = Math.floor(age / 60);
		unit = 'minute';
	} else if (age >= 5) {
		value = age;
	}
	let rtf: Intl.RelativeTimeFormat;
	try {
		rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
	} catch {
		rtf = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' });
	}
	return rtf.format(-value, unit);
}

// What a failed update means, in plain words, for the title and for screen
// readers when the panel is off and nothing else says why the count is a dash.
export function failureNote(count: number | null, lastGoodMs: number | null, nowMs: number, locale: string): string {
	if (count === null || lastGoodMs === null) return 'Could not update. No count yet';
	return `Could not update. Last count ${formatCount(count, locale)}, ${relativeTime((nowMs - lastGoodMs) / 1000, locale)}`;
}

export type Box = { left: number; top: number; right: number; bottom: number };

// Top left corner for a panel of `w` by `h` next to `anchor`, inside a
// `vw` by `vh` window. Below the anchor when it fits, above when it does not
// and there is more room above, then clamped so no edge is crossed.
export function placePanel(anchor: Box, w: number, h: number, vw: number, vh: number, gap = 8, margin = 8): { left: number; top: number } {
	const below = anchor.bottom + gap;
	let top = below;
	if (below + h > vh - margin && anchor.top > vh - anchor.bottom) top = anchor.top - gap - h;
	top = Math.max(margin, Math.min(top, vh - h - margin));
	let left = (anchor.left + anchor.right) / 2 - w / 2;
	left = Math.max(margin, Math.min(left, vw - w - margin));
	return { left, top };
}
