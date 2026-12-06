// Keeps track of the main window and its route. The host specific parts are
// injected so node can drive this with fakes. When the window is replaced the
// old history listener is removed, listeners are told through onWindow, and the
// watch attaches to the new window and reports its route again.

import { appIdFromPath } from './logic';

export type HistoryLike = {
	location?: { pathname?: string };
	listen?: (cb: (a: unknown, b?: unknown) => void) => () => void;
};

export type MainWindow = { document: unknown; history: HistoryLike };

export type WatchDeps = {
	// The live main window, or null when there is none.
	getMain: () => MainWindow | null;
	// Called with a function to run when a window may have been created or
	// destroyed. Returns the unsubscribe function.
	subscribe: (onSignal: () => void) => () => void;
	setTimer: (fn: () => void, ms: number) => unknown;
	clearTimer: (h: unknown) => void;
	// null means the main window is gone.
	onWindow: (document: unknown | null) => void;
	onApp: (appId: number | null) => void;
};

const RETRY_START_MS = 500;
const RETRY_CAP_MS = 30_000;

export function createPageWatch(deps: WatchDeps): () => void {
	let stopped = false;
	let cur: MainWindow | null = null;
	let unlisten: (() => void) | null = null;
	let last: number | null | undefined;
	let retry: unknown = null;
	let retryMs = RETRY_START_MS;

	const clearRetry = () => {
		if (retry !== null) deps.clearTimer(retry);
		retry = null;
	};

	const detach = () => {
		if (unlisten) unlisten();
		unlisten = null;
	};

	const report = (path: unknown) => {
		if (stopped) return;
		const id = appIdFromPath(path);
		if (id === last) return;
		last = id;
		deps.onApp(id);
	};

	function refresh() {
		if (stopped) return;
		clearRetry();
		const m = deps.getMain();
		if (m && cur && m.history === cur.history && m.document === cur.document) return;
		detach();
		if (!m) {
			if (cur) {
				cur = null;
				last = undefined;
				deps.onWindow(null);
				deps.onApp(null);
			}
			// The signal can come before the window object is usable, so keep
			// looking with a growing wait. One timer, no give up, no work in between.
			retry = deps.setTimer(() => {
				retry = null;
				retryMs = Math.min(retryMs * 2, RETRY_CAP_MS);
				refresh();
			}, retryMs);
			return;
		}
		retryMs = RETRY_START_MS;
		cur = m;
		last = undefined;
		deps.onWindow(m.document);
		if (typeof m.history.listen !== 'function') return;
		// history v4 passes (location, action), v5 passes ({location, action}).
		unlisten = m.history.listen((a) => {
			if (cur !== m) return;
			const o = a as { pathname?: string; location?: { pathname?: string } } | null;
			report(o?.pathname ?? o?.location?.pathname);
		});
		report(m.history.location?.pathname);
	}

	const unsubscribe = deps.subscribe(refresh);
	refresh();

	return () => {
		if (stopped) return;
		stopped = true;
		unsubscribe();
		clearRetry();
		detach();
		cur = null;
	};
}
