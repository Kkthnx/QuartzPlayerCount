import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from '../frontend/boot.ts';
import { createSettingsStore, loadSettings } from '../frontend/settings.ts';

function env({ load = () => Promise.resolve(), startImpl } = {}) {
	const e = { slot: undefined, listeners: new Set(), started: 0, stopped: 0, releases: 0 };
	e.deps = {
		takePrevious: () => {
			const p = e.slot;
			e.slot = undefined;
			return p;
		},
		setSlot: (t) => (e.slot = t),
		clearSlot: (t) => {
			if (e.slot === t) e.slot = undefined;
		},
		addPageHide: (f) => e.listeners.add(f),
		removePageHide: (f) => e.listeners.delete(f),
		loadSettings: load,
		start: startImpl ?? (() => {
			e.started++;
			return () => e.stopped++;
		}),
	};
	return e;
}

test('boot installs teardown before the load and starts after it', async () => {
	let release;
	const e = env({ load: () => new Promise((r) => (release = r)) });
	const p = boot(e.deps);
	assert.equal(typeof e.slot, 'function');
	assert.equal(e.listeners.size, 1);
	assert.equal(e.started, 0);
	release();
	assert.equal(await p, true);
	assert.equal(e.started, 1);
	e.slot();
	assert.equal(e.stopped, 1);
	assert.equal(e.listeners.size, 0);
	assert.equal(e.slot, undefined);
});

test('pagehide during the load means start never runs', async () => {
	let release;
	const e = env({ load: () => new Promise((r) => (release = r)) });
	const p = boot(e.deps);
	[...e.listeners][0]();
	release();
	assert.equal(await p, false);
	assert.equal(e.started, 0);
	assert.equal(e.listeners.size, 0);
	assert.equal(e.slot, undefined);
});

test('a second load during the load cancels the first', async () => {
	let r1;
	const e1 = env({ load: () => new Promise((r) => (r1 = r)) });
	const p1 = boot(e1.deps);
	const e2 = env();
	e2.deps.takePrevious = e1.deps.takePrevious;
	e2.deps.setSlot = e1.deps.setSlot;
	e2.deps.clearSlot = e1.deps.clearSlot;
	await boot(e2.deps);
	r1();
	assert.equal(await p1, false);
	assert.equal(e1.started, 0);
	assert.equal(e2.started, 1);
});

test('a throwing start releases the slot and the listener and rethrows', async () => {
	const e = env({
		startImpl: () => {
			throw new Error('boom');
		},
	});
	await assert.rejects(boot(e.deps), /boom/);
	assert.equal(e.listeners.size, 0);
	assert.equal(e.slot, undefined);
});

test('loadSettings applies the saved value', async () => {
	const s = createSettingsStore();
	await loadSettings(s, async () => ({ intervalSeconds: 120 }), 50);
	assert.equal(s.get().intervalSeconds, 120);
});

test('loadSettings keeps defaults on timeout and on failure, and never rejects', async () => {
	const s = createSettingsStore();
	const warn = console.warn;
	console.warn = () => {};
	const t = Date.now();
	await loadSettings(s, () => new Promise(() => {}), 20);
	await loadSettings(s, () => Promise.reject(new Error('x')), 20);
	console.warn = warn;
	assert.equal(s.get().intervalSeconds, 60);
	assert.ok(Date.now() - t < 1000);
});
