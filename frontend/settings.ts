// The three user settings, their validation and a small store that tells
// listeners when they change. No host imports, so node can run it directly.

export const INTERVAL_CHOICES = [30, 60, 120, 300] as const;

export type Settings = {
	intervalSeconds: number;
	showArrow: boolean;
	showPanel: boolean;
};

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
	intervalSeconds: 60,
	showArrow: true,
	showPanel: true,
});

// The key under which the host stores the settings object.
export const SETTINGS_KEY = 'settings';

// Anything that is not exactly one of the offered intervals becomes 60, so a
// hand edited config can never push the refresh below the 30 second floor.
export function normalizeSettings(raw: unknown): Settings {
	const o = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
	const interval = o.intervalSeconds;
	return {
		intervalSeconds: (INTERVAL_CHOICES as readonly unknown[]).includes(interval) ? (interval as number) : DEFAULT_SETTINGS.intervalSeconds,
		showArrow: typeof o.showArrow === 'boolean' ? o.showArrow : DEFAULT_SETTINGS.showArrow,
		showPanel: typeof o.showPanel === 'boolean' ? o.showPanel : DEFAULT_SETTINGS.showPanel,
	};
}

export function sameSettings(a: Settings, b: Settings): boolean {
	return a.intervalSeconds === b.intervalSeconds && a.showArrow === b.showArrow && a.showPanel === b.showPanel;
}

export type SettingsSource = {
	get: () => Settings;
	subscribe: (cb: (next: Settings, prev: Settings) => void) => () => void;
};

export type SettingsStore = SettingsSource & {
	// Validates `raw` and notifies listeners only when the result differs.
	replace: (raw: unknown) => void;
};

export function createSettingsStore(initial?: unknown): SettingsStore {
	let current = normalizeSettings(initial);
	const listeners = new Set<(next: Settings, prev: Settings) => void>();
	return {
		get: () => current,
		subscribe(cb) {
			listeners.add(cb);
			return () => {
				listeners.delete(cb);
			};
		},
		replace(raw) {
			const next = normalizeSettings(raw);
			if (sameSettings(next, current)) return;
			const prev = current;
			current = next;
			for (const cb of [...listeners]) {
				try {
					cb(next, prev);
				} catch (e) {
					console.error('[quartz-player-count] settings listener failed', e);
				}
			}
		},
	};
}

// Reads the saved value into the store. A missing value, a failed read or a
// read slower than timeoutMs leaves the defaults in place. Never rejects.
export async function loadSettings(store: SettingsStore, read: () => Promise<unknown>, timeoutMs: number): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const saved = await Promise.race([
			read(),
			new Promise<undefined>((resolve) => {
				timer = setTimeout(() => resolve(undefined), timeoutMs);
			}),
		]);
		store.replace(saved);
	} catch (e) {
		console.warn('[quartz-player-count] could not read settings, using defaults', e);
	} finally {
		clearTimeout(timer);
	}
}
