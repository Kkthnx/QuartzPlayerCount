import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings, createSettingsStore, DEFAULT_SETTINGS } from '../frontend/settings.ts';

test('missing or malformed input gives the defaults', () => {
	for (const raw of [undefined, null, 5, 'x', [], true, {}]) {
		assert.deepEqual(normalizeSettings(raw), { intervalSeconds: 60, showArrow: true, showPanel: true });
	}
});

test('each offered interval is kept', () => {
	for (const s of [30, 60, 120, 300]) assert.equal(normalizeSettings({ intervalSeconds: s }).intervalSeconds, s);
});

test('any other interval falls back to 60 and never goes below 30', () => {
	for (const bad of [0, 1, 10, 29, 31, 45, 59, 61, 600, -30, NaN, Infinity, '30', '60', null, undefined, true, {}, [30], 30.5]) {
		assert.equal(normalizeSettings({ intervalSeconds: bad }).intervalSeconds, 60, String(bad));
	}
});

test('booleans must be real booleans, otherwise they default to true', () => {
	assert.equal(normalizeSettings({ showArrow: false }).showArrow, false);
	assert.equal(normalizeSettings({ showPanel: false }).showPanel, false);
	for (const bad of [0, 1, 'false', 'true', null, {}, []]) {
		assert.equal(normalizeSettings({ showArrow: bad }).showArrow, true, String(bad));
		assert.equal(normalizeSettings({ showPanel: bad }).showPanel, true, String(bad));
	}
});

test('one bad field does not spoil the others', () => {
	assert.deepEqual(normalizeSettings({ intervalSeconds: 120, showArrow: 'no', showPanel: false }), {
		intervalSeconds: 120,
		showArrow: true,
		showPanel: false,
	});
});

test('unknown keys are dropped', () => {
	assert.deepEqual(Object.keys(normalizeSettings({ intervalSeconds: 30, extra: 1 })).sort(), ['intervalSeconds', 'showArrow', 'showPanel']);
});

test('defaults object is frozen', () => {
	assert.throws(() => {
		'use strict';
		DEFAULT_SETTINGS.intervalSeconds = 5;
	});
});

test('store notifies on a real change only, with next and prev', () => {
	const store = createSettingsStore();
	const seen = [];
	const off = store.subscribe((n, p) => seen.push([n, p]));
	store.replace({});
	store.replace({ intervalSeconds: 'bad' });
	assert.equal(seen.length, 0);
	store.replace({ intervalSeconds: 300 });
	assert.equal(seen.length, 1);
	assert.equal(seen[0][0].intervalSeconds, 300);
	assert.equal(seen[0][1].intervalSeconds, 60);
	assert.equal(store.get().intervalSeconds, 300);
	off();
	store.replace({ intervalSeconds: 30 });
	assert.equal(seen.length, 1);
});

test('a throwing listener does not block the others', () => {
	const store = createSettingsStore();
	let ok = 0;
	const log = console.error;
	console.error = () => {};
	store.subscribe(() => {
		throw new Error('x');
	});
	store.subscribe(() => ok++);
	store.replace({ showArrow: false });
	console.error = log;
	assert.equal(ok, 1);
});
