// Looks up Steam's own class names at runtime. The hashes change between
// client builds, so nothing here is hard coded. Keys are the stable names
// from the play bar class module.

import { classMapList, findClassModule } from '@steambrew/client';

export type StatClasses = {
	GameStatsSection: string;
	GameStat: string;
	GameStatIcon: string;
	GameStatRight: string;
	PlayBarLabel: string;
	PlayBarDetailLabel: string;
	PlayBar: string;
};

let cached: StatClasses | null = null;

// Returns null until Steam has loaded the module. A miss is not cached so a
// later call can succeed.
export function statClasses(): StatClasses | null {
	if (cached) return cached;
	const m = findClassModule(
		(c: Record<string, string>) =>
			!!(c.GameStatsSection && c.GameStat && c.GameStatIcon && c.GameStatRight && c.PlayBarLabel && c.PlayBarDetailLabel && c.PlayBar),
	);
	if (!m) return null;
	cached = {
		GameStatsSection: m.GameStatsSection,
		GameStat: m.GameStat,
		GameStatIcon: m.GameStatIcon,
		GameStatRight: m.GameStatRight,
		PlayBarLabel: m.PlayBarLabel,
		PlayBarDetailLabel: m.PlayBarDetailLabel,
		PlayBar: m.PlayBar,
	};
	return cached;
}

// Every stats row currently in the document. The play bar exists twice, a
// sticky copy and the in-page one, and both should show the count.
export function findStatRows(doc: Document): Element[] {
	const c = statClasses();
	if (!c) return [];
	return Array.from(doc.getElementsByClassName(c.GameStatsSection));
}

// The element that holds the game page content and survives route changes.
// The same key maps to different hashes in different class modules, so the
// module that matches this document is the one that finds an element. Null
// when the library page is not mounted.
export function findPageContainer(doc: Document): Element | null {
	for (const m of classMapList as Array<Record<string, string>>) {
		const hash = m.AppDetailsTransitionGroup;
		if (!hash) continue;
		const el = doc.getElementsByClassName(hash)[0];
		if (el) return el;
	}
	return null;
}
