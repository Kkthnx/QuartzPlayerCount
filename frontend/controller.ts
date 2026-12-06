// Wires the route watch, the refresh loop and the stat elements together.
// start() returns a function that undoes everything it set up.

import { createLoop, type StatState } from './loop';
import { watchGamePage } from './page';
import { mountStat, type StatHandle } from './stat';
import { findPageContainer, findStatRows } from './steam';

const DEFAULT_INTERVAL_SECONDS = 60;
// Only used when the library page container is not mounted yet, which is not
// seen on a running client. Doubling wait, capped, stops on the next route change.
const CONTAINER_RETRY_START_MS = 250;
const CONTAINER_RETRY_CAP_MS = 5000;

export function start(fetchRaw: (appId: number) => Promise<unknown>): () => void {
	let stopped = false;
	let currentApp: number | null = null;
	let lastState: StatState | null = null;
	let doc: Document | null = null;
	const mounted = new Map<Element, StatHandle>();
	let discovery: MutationObserver | null = null;
	let discoveryTimer: ReturnType<typeof setTimeout> | null = null;

	const loop = createLoop({
		fetchCount: fetchRaw,
		now: () => Date.now(),
		setTimer: (fn, ms) => setTimeout(fn, ms),
		clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
		isHidden: () => doc?.hidden ?? false,
		intervalSeconds: () => DEFAULT_INTERVAL_SECONDS,
		onState: (appId, state) => {
			if (stopped || appId !== currentApp) return;
			lastState = state;
			for (const h of mounted.values()) h.update(state);
		},
	});

	const onVisibility = () => loop.setHidden(doc?.hidden ?? false);

	function stopDiscovery() {
		discovery?.disconnect();
		discovery = null;
		if (discoveryTimer !== null) clearTimeout(discoveryTimer);
		discoveryTimer = null;
	}

	function clearMounts() {
		stopDiscovery();
		for (const h of mounted.values()) h.destroy();
		mounted.clear();
	}

	// Drops stats whose row has left the document and mounts into rows that
	// have none yet.
	function scan(appId: number) {
		if (!doc) return;
		for (const [row, h] of mounted) {
			if (!row.isConnected) {
				h.destroy();
				mounted.delete(row);
			}
		}
		for (const row of findStatRows(doc)) {
			if (mounted.has(row)) continue;
			const h = mountStat(row, appId, () => {
				if (mounted.get(row) !== h) return;
				h.destroy();
				mounted.delete(row);
				if (!stopped && currentApp === appId) scan(appId);
			}, () => DEFAULT_INTERVAL_SECONDS);
			mounted.set(row, h);
			if (lastState) h.update(lastState);
		}
	}

	// Finds the play bar rows for the current route. One MutationObserver,
	// scoped to the game page container (the class key AppDetailsTransitionGroup,
	// resolved at runtime), child list changes only. It stays connected for the
	// lifetime of the route, because Steam can swap a row for a new one at any
	// time during the page's life and the leaving page's rows disappear without
	// any signal inside them. It is disconnected on route change, window change
	// and unload.
	function discover(appId: number, wait: number) {
		discoveryTimer = null;
		if (stopped || !doc || appId !== currentApp) return;
		scan(appId);
		const container = findPageContainer(doc);
		if (!container) {
			discoveryTimer = setTimeout(() => discover(appId, Math.min(wait * 2, CONTAINER_RETRY_CAP_MS)), wait);
			return;
		}
		discovery?.disconnect();
		discovery = new MutationObserver(() => {
			if (stopped || appId !== currentApp) return stopDiscovery();
			scan(appId);
		});
		discovery.observe(container, { childList: true, subtree: true });
	}

	function setDocument(next: Document | null) {
		if (next === doc) return;
		doc?.removeEventListener('visibilitychange', onVisibility);
		clearMounts();
		doc = next;
		currentApp = null;
		lastState = null;
		loop.stop();
		doc?.addEventListener('visibilitychange', onVisibility);
	}

	const stopWatch = watchGamePage(
		(appId) => {
			if (stopped) return;
			clearMounts();
			currentApp = appId;
			lastState = null;
			if (appId === null) {
				loop.stop();
				return;
			}
			loop.start(appId);
			discover(appId, CONTAINER_RETRY_START_MS);
		},
		(next) => {
			if (!stopped) setDocument(next);
		},
	);

	return () => {
		if (stopped) return;
		stopped = true;
		stopWatch();
		loop.stop();
		clearMounts();
		doc?.removeEventListener('visibilitychange', onVisibility);
		doc = null;
	};
}
