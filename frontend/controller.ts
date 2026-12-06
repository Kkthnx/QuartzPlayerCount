// Wires the route watch, the refresh loop and the stat elements together.
// start() returns a function that undoes everything it set up.

import { createLoop, type StatState } from './loop';
import { mainDocument, watchGamePage } from './page';
import { mountStat, type StatHandle } from './stat';
import { findStatRows } from './steam';

const DEFAULT_INTERVAL_SECONDS = 60;
// Steam renders the play bar a moment after the route changes. For a short
// window after each route change we look for new rows, then rely on the
// row observer alone.
const SETTLE_STEP_MS = 100;
const SETTLE_STEPS = 30;

export function start(fetchRaw: (appId: number) => Promise<unknown>): () => void {
	let stopped = false;
	let currentApp: number | null = null;
	let lastState: StatState | null = null;
	const mounted = new Map<Element, StatHandle>();
	let settle: ReturnType<typeof setTimeout> | null = null;
	let visDoc: Document | null = null;

	const loop = createLoop({
		fetchCount: fetchRaw,
		now: () => Date.now(),
		setTimer: (fn, ms) => setTimeout(fn, ms),
		clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
		isHidden: () => mainDocument()?.hidden ?? false,
		intervalSeconds: () => DEFAULT_INTERVAL_SECONDS,
		onState: (appId, state) => {
			if (stopped || appId !== currentApp) return;
			lastState = state;
			for (const h of mounted.values()) h.update(state);
		},
	});

	const onVisibility = () => loop.setHidden(mainDocument()?.hidden ?? false);

	function watchVisibility() {
		const doc = mainDocument();
		if (!doc || doc === visDoc) return;
		visDoc?.removeEventListener('visibilitychange', onVisibility);
		visDoc = doc;
		doc.addEventListener('visibilitychange', onVisibility);
	}

	function clearMounts() {
		if (settle !== null) clearTimeout(settle);
		settle = null;
		for (const h of mounted.values()) h.destroy();
		mounted.clear();
	}

	function scan(doc: Document, appId: number) {
		for (const [row, h] of mounted) {
			if (!row.isConnected) {
				h.destroy();
				mounted.delete(row);
			}
		}
		for (const row of findStatRows(doc)) {
			if (mounted.has(row)) continue;
			const h = mountStat(row, appId);
			mounted.set(row, h);
			if (lastState) h.update(lastState);
		}
	}

	function settleLoop(appId: number, step: number) {
		settle = null;
		if (stopped || appId !== currentApp) return;
		const doc = mainDocument();
		if (doc) scan(doc, appId);
		if (step + 1 < SETTLE_STEPS) settle = setTimeout(() => settleLoop(appId, step + 1), SETTLE_STEP_MS);
	}

	const stopWatch = watchGamePage((appId) => {
		if (stopped) return;
		clearMounts();
		currentApp = appId;
		lastState = null;
		watchVisibility();
		if (appId === null) {
			loop.stop();
			return;
		}
		loop.start(appId);
		settleLoop(appId, 0);
	});

	return () => {
		if (stopped) return;
		stopped = true;
		stopWatch();
		loop.stop();
		clearMounts();
		visDoc?.removeEventListener('visibilitychange', onVisibility);
		visDoc = null;
	};
}
