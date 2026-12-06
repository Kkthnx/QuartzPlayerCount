import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidAppId, nextDelay, trendOf, peakOf, formatCount } from '../frontend/logic.ts';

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
