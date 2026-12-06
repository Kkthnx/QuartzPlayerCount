import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidAppId, nextDelay, trendOf, peakOf, formatCount, failureNote } from '../frontend/logic.ts';

test('isValidAppId rejects out of range and non integers', () => {
	for (const bad of [0, -1, 1.5, 2147483648, '730', null, undefined, NaN, Infinity, {}, true]) {
		assert.equal(isValidAppId(bad), false, String(bad));
	}
});

test('isValidAppId accepts the whole valid range', () => {
	assert.equal(isValidAppId(730), true);
	assert.equal(isValidAppId(1), true);
	assert.equal(isValidAppId(2147483647), true);
});

test('nextDelay steps 60, 120, 300, 600 and caps', () => {
	assert.deepEqual([0, 1, 2, 3, 9].map((f) => nextDelay(f, 60)), [60, 120, 300, 600, 600]);
});

test('nextDelay caps at 600 s but never below the base', () => {
	assert.deepEqual([0, 1, 2, 3, 9].map((f) => nextDelay(f, 120)), [120, 240, 600, 600, 600]);
	assert.deepEqual([0, 1, 2, 3, 9].map((f) => nextDelay(f, 300)), [300, 600, 600, 600, 600]);
	assert.deepEqual([0, 1, 2, 3, 9].map((f) => nextDelay(f, 30)), [30, 60, 150, 300, 300]);
	assert.equal(nextDelay(5, 900), 900);
});

test('nextDelay treats bad failure counts as zero', () => {
	assert.equal(nextDelay(-3, 60), 60);
	assert.equal(nextDelay(NaN, 60), 60);
});

const now = 100000;

test('trendOf is up when the hour old sample is 2 percent lower', () => {
	const s = [{ t: now - 3600, n: 1000 }, { t: now, n: 1020 }];
	assert.equal(trendOf(s, now), 'up');
});

test('trendOf is down when the count fell by 2 percent', () => {
	const s = [{ t: now - 3600, n: 1000 }, { t: now, n: 980 }];
	assert.equal(trendOf(s, now), 'down');
});

test('trendOf is null under 1 percent', () => {
	const s = [{ t: now - 3600, n: 1000 }, { t: now, n: 1009 }];
	assert.equal(trendOf(s, now), null);
});

test('trendOf is null with only a 2000 s old sample', () => {
	assert.equal(trendOf([{ t: now - 2000, n: 1000 }], now), null);
});

test('trendOf ignores old samples outside 3000 to 4200 s', () => {
	const s = [{ t: now - 4300, n: 1000 }, { t: now, n: 2000 }];
	assert.equal(trendOf(s, now), null);
});

test('trendOf picks the sample nearest 3600 s and accepts unsorted input', () => {
	// The 3650 s sample is nearest and sits above the newest count, so the
	// result is down. Either other candidate alone would give up.
	const s = [
		{ t: now, n: 1100 },
		{ t: now - 4100, n: 500 },
		{ t: now - 3650, n: 1200 },
		{ t: now - 3100, n: 900 },
	];
	assert.equal(trendOf(s, now), 'down');
});

test('trendOf counts old samples at exactly 3000 s and 4200 s', () => {
	assert.equal(trendOf([{ t: now - 3000, n: 1000 }, { t: now, n: 1100 }], now), 'up');
	assert.equal(trendOf([{ t: now - 4200, n: 1000 }, { t: now, n: 1100 }], now), 'up');
});

test('trendOf ignores old samples at 2999 s and 4201 s', () => {
	assert.equal(trendOf([{ t: now - 2999, n: 1000 }, { t: now, n: 1100 }], now), null);
	assert.equal(trendOf([{ t: now - 4201, n: 1000 }, { t: now, n: 1100 }], now), null);
});

test('trendOf counts a change of exactly 1 percent', () => {
	assert.equal(trendOf([{ t: now - 3600, n: 1000 }, { t: now, n: 1010 }], now), 'up');
	assert.equal(trendOf([{ t: now - 3600, n: 1000 }, { t: now, n: 990 }], now), 'down');
});

test('trendOf handles empty, future and zero old values', () => {
	assert.equal(trendOf([], now), null);
	assert.equal(trendOf([{ t: now + 10, n: 5 }], now), null);
	assert.equal(trendOf([{ t: now - 3600, n: 0 }, { t: now, n: 0 }], now), null);
	assert.equal(trendOf([{ t: now - 3600, n: 0 }, { t: now, n: 7 }], now), 'up');
});

test('peakOf ignores samples older than 86400 s', () => {
	const s = [{ t: now - 86401, n: 9999 }, { t: now - 86400, n: 50 }, { t: now - 100, n: 40 }];
	assert.equal(peakOf(s, now), 50);
});

test('peakOf is null with no samples in range and ignores the future', () => {
	assert.equal(peakOf([], now), null);
	assert.equal(peakOf([{ t: now - 90000, n: 5 }], now), null);
	assert.equal(peakOf([{ t: now + 5, n: 5 }], now), null);
});

test('formatCount groups digits', () => {
	assert.equal(formatCount(1234567, 'en-US'), '1,234,567');
	assert.equal(formatCount(0, 'en-US'), '0');
});

test('formatCount falls back for a bad locale', () => {
	assert.equal(formatCount(1234, 'not a locale!!'), '1,234');
	assert.equal(formatCount(1234, ''), '1,234');
});

import { isFresh, windowSamples, sparklinePath, sparklinePoints, relativeTime } from '../frontend/logic.ts';

test('isFresh allows two intervals and rejects older, null and future', () => {
	assert.equal(isFresh(1_000_000, 1_000_000 + 120_000, 60), true);
	assert.equal(isFresh(1_000_000, 1_000_000 + 120_001, 60), false);
	assert.equal(isFresh(null, 5, 60), false);
	assert.equal(isFresh(2_000, 1_000, 60), false);
	assert.equal(isFresh(NaN, 1_000, 60), false);
});

test('windowSamples drops old and future samples and sorts', () => {
	const t = 200000;
	const s = [{ t: t - 100, n: 2 }, { t: t - 90000, n: 9 }, { t: t + 5, n: 7 }, { t: t - 500, n: 1 }];
	assert.deepEqual(windowSamples(s, t).map((x) => x.n), [1, 2]);
});

test('sparklinePath is empty for 0 and 1 samples', () => {
	assert.equal(sparklinePath([], 1000, 100, 20), '');
	assert.equal(sparklinePath([{ t: 1000, n: 5 }], 1000, 100, 20), '');
});

test('sparklinePath for 2 samples maps the full 24 hour axis', () => {
	const t = 200000;
	const s = [{ t: t - 86400, n: 10 }, { t, n: 30 }];
	assert.equal(sparklinePath(s, t, 100, 20, 2), 'M2 18L98 2');
});

test('sparklinePath puts a flat line mid height and a short history on the right', () => {
	const t = 200000;
	const pts = sparklinePoints([{ t: t - 600, n: 5 }, { t, n: 5 }], t, 100, 20, 2);
	assert.equal(pts[0].y, 10);
	assert.equal(pts[1].y, 10);
	assert.ok(pts[0].x > 90 && pts[1].x === 98);
});

test('sparklinePath handles 288 samples inside the box', () => {
	const t = 500000;
	const s = [];
	for (let i = 0; i < 288; i++) s.push({ t: t - (287 - i) * 300, n: 1000 + ((i * 37) % 200) });
	const d = sparklinePath(s, t, 240, 56, 2);
	assert.equal((d.match(/[ML]/g) ?? []).length, 288);
	for (const p of sparklinePoints(s, t, 240, 56, 2)) {
		assert.ok(p.x >= 2 && p.x <= 238 && p.y >= 2 && p.y <= 54);
	}
});

test('relativeTime picks seconds, minutes and hours', () => {
	assert.equal(relativeTime(0, 'en-US'), 'now');
	assert.equal(relativeTime(4, 'en-US'), 'now');
	assert.equal(relativeTime(12, 'en-US'), '12 seconds ago');
	assert.equal(relativeTime(60, 'en-US'), '1 minute ago');
	assert.equal(relativeTime(185, 'en-US'), '3 minutes ago');
	assert.equal(relativeTime(7300, 'en-US'), '2 hours ago');
	assert.equal(relativeTime(-5, 'en-US'), 'now');
	assert.equal(relativeTime(NaN, 'en-US'), 'now');
});

import { placePanel } from '../frontend/logic.ts';

test('placePanel goes below and centered when there is room', () => {
	const p = placePanel({ left: 400, top: 100, right: 500, bottom: 148 }, 256, 140, 1000, 800);
	assert.deepEqual(p, { left: 322, top: 156 });
});

test('placePanel flips above near the bottom and shifts in from the right edge', () => {
	const p = placePanel({ left: 900, top: 700, right: 990, bottom: 748 }, 256, 140, 1000, 800);
	assert.deepEqual(p, { left: 736, top: 552 });
});

test('placePanel shifts in from the left edge and stays inside when it fits nowhere', () => {
	assert.equal(placePanel({ left: 0, top: 100, right: 40, bottom: 140 }, 256, 140, 1000, 800).left, 8);
	const tall = placePanel({ left: 0, top: 50, right: 40, bottom: 90 }, 256, 760, 1000, 800);
	assert.ok(tall.top >= 8 && tall.top + 760 <= 800 - 8 + 8);
});

test('failureNote says why and when, or that there is no count yet', () => {
	const now = 10_000_000;
	assert.equal(failureNote(1234, now - 5 * 60_000, now, 'en-US'), 'Could not update. Last count 1,234, 5 minutes ago');
	assert.equal(failureNote(0, now - 2 * 3600_000, now, 'en-US'), 'Could not update. Last count 0, 2 hours ago');
	assert.equal(failureNote(null, null, now, 'en-US'), 'Could not update. No count yet');
	assert.equal(failureNote(5, null, now, 'en-US'), 'Could not update. No count yet');
});
