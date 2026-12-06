// Host side of the route watch. Steam's main window keeps its own history
// object, the same one its router renders from, so listening to it tells us
// the moment the route changes. Window creation and destruction come from the
// popup manager callbacks that Millennium's own window hook uses. When the
// main window is closed and recreated those callbacks fire and the watch
// re-attaches. Nothing scans or polls the page.

import { Router } from '@steambrew/client';
import { createPageWatch, type MainWindow } from './watch';

type WindowInstance = {
	BrowserWindow?: Window;
	History?: MainWindow['history'];
	IsMainDesktopWindow?: () => boolean;
};

type PopupManager = {
	AddPopupCreatedCallback?: (cb: () => void) => { Unregister?: () => void } | void;
	AddPopupDestroyedCallback?: (cb: () => void) => { Unregister?: () => void } | void;
};

const MAIN_WINDOW_NAME = 'SP Desktop_uid0';

function instances(): WindowInstance[] {
	return ((Router as unknown as { WindowStore?: { SteamUIWindows?: WindowInstance[] } }).WindowStore?.SteamUIWindows ?? []) as WindowInstance[];
}

function mainInstance(): WindowInstance | null {
	const list = instances();
	return (
		list.find((w) => w?.BrowserWindow?.name === MAIN_WINDOW_NAME) ??
		list.find((w) => typeof w?.IsMainDesktopWindow === 'function' && w.IsMainDesktopWindow()) ??
		null
	);
}

// The live main window or null. A closed window or one without a document
// does not count.
function getMain(): MainWindow | null {
	const inst = mainInstance();
	const win = inst?.BrowserWindow;
	if (!inst || !win || win.closed || !win.document || !inst.History) return null;
	return { document: win.document, history: inst.History };
}

function subscribe(onSignal: () => void): () => void {
	const pm = (window as unknown as { g_PopupManager?: PopupManager }).g_PopupManager;
	if (!pm) return () => {};
	let active = true;
	const cb = () => {
		if (active) onSignal();
	};
	// Each Add call returns a registration with Unregister.
	const regs = [pm.AddPopupCreatedCallback?.(cb), pm.AddPopupDestroyedCallback?.(cb)];
	return () => {
		active = false;
		for (const r of regs) r?.Unregister?.();
	};
}

// Calls onApp with the game's app id whenever the main window moves onto a
// game page, and with null when it moves anywhere else or the window goes
// away. onWindow gets the main document, or null, each time the window
// changes. The returned function removes every listener and timer.
export function watchGamePage(onApp: (appId: number | null) => void, onWindow: (doc: Document | null) => void): () => void {
	return createPageWatch({
		getMain,
		subscribe,
		setTimer: (fn, ms) => setTimeout(fn, ms),
		clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
		onWindow: (d) => onWindow(d as Document | null),
		onApp,
	});
}
