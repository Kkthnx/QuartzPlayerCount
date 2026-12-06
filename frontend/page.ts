// Route detection. Steam's main window keeps its own history object, the same
// one its router renders from. Listening to it tells us the moment the route
// changes, so nothing has to scan or poll the page.

import { Router } from '@steambrew/client';
import { appIdFromPath } from './logic';

type HistoryLike = {
	location?: { pathname?: string };
	listen?: (cb: (a: unknown, b?: unknown) => void) => () => void;
};

type WindowInstance = {
	BrowserWindow?: Window;
	History?: HistoryLike;
	IsMainDesktopWindow?: () => boolean;
};

const MAIN_WINDOW_NAME = 'SP Desktop_uid0';
const ATTACH_TRIES = 20;
const ATTACH_WAIT_MS = 500;

function mainInstance(): WindowInstance | null {
	const list = ((Router as unknown as { WindowStore?: { SteamUIWindows?: WindowInstance[] } }).WindowStore?.SteamUIWindows ?? []) as WindowInstance[];
	return (
		list.find((w) => w?.BrowserWindow?.name === MAIN_WINDOW_NAME) ??
		list.find((w) => typeof w?.IsMainDesktopWindow === 'function' && w.IsMainDesktopWindow()) ??
		null
	);
}

// The main window's document, or null while Steam has not created it.
export function mainDocument(): Document | null {
	return mainInstance()?.BrowserWindow?.document ?? null;
}

// Calls onApp with the game's app id whenever the main window moves onto a
// game page, and with null when it moves anywhere else. Repeated reports of
// the same value are dropped. The returned function removes the history
// listener and cancels the attach retry.
export function watchGamePage(onApp: (appId: number | null) => void): () => void {
	let stopped = false;
	let unlisten: (() => void) | null = null;
	let retry: ReturnType<typeof setTimeout> | null = null;
	let last: number | null | undefined;

	const report = (path: unknown) => {
		if (stopped) return;
		const id = appIdFromPath(path);
		if (id === last) return;
		last = id;
		onApp(id);
	};

	// history v4 passes (location, action), v5 passes ({location, action}).
	const onChange = (a: unknown) => {
		const o = a as { pathname?: string; location?: { pathname?: string } } | null;
		report(o?.pathname ?? o?.location?.pathname);
	};

	const attach = (): boolean => {
		const hist = mainInstance()?.History;
		if (!hist || typeof hist.listen !== 'function') return false;
		unlisten = hist.listen(onChange);
		report(hist.location?.pathname);
		return true;
	};

	// The plugin can load before the main window exists. A short bounded retry
	// waits for it, then stops.
	let tries = 0;
	const tryAttach = () => {
		retry = null;
		if (stopped || attach()) return;
		if (++tries < ATTACH_TRIES) retry = setTimeout(tryAttach, ATTACH_WAIT_MS);
		else console.warn('[quartz-player-count] main window history not found, route watch is off');
	};
	tryAttach();

	return () => {
		stopped = true;
		if (retry !== null) clearTimeout(retry);
		retry = null;
		if (unlisten) unlisten();
		unlisten = null;
	};
}
