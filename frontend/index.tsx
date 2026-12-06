import { callable, DropdownItem, pluginConfig, subscribePluginConfig, ToggleField } from '@steambrew/client';
import { useEffect, useState } from 'react';
import { start } from './controller';
import { createSettingsStore, INTERVAL_CHOICES, SETTINGS_KEY, type Settings } from './settings';

const fetchCount = callable<[{ appId: number }], string>('FetchPlayerCount');

type Slot = { __quartzPlayerCountStop?: () => void };

// How long start waits for the saved settings before using the defaults.
const LOAD_TIMEOUT_MS = 2000;

const INTERVAL_LABELS: Record<number, string> = {
	30: '30 seconds',
	60: '1 minute',
	120: '2 minutes',
	300: '5 minutes',
};

const settings = createSettingsStore();

// Saves the whole settings object. The host does not echo a change made from
// the frontend back to its own subscribers, so the store is updated here too.
function change(patch: Partial<Settings>) {
	const next = { ...settings.get(), ...patch };
	settings.replace(next);
	pluginConfig.set(SETTINGS_KEY, settings.get()).catch((e: unknown) => {
		console.warn('[quartz-player-count] could not save settings', e);
	});
}

function SettingsPage() {
	const [current, setCurrent] = useState(settings.get());
	useEffect(() => {
		setCurrent(settings.get());
		return settings.subscribe(setCurrent);
	}, []);
	return (
		<div>
			<DropdownItem
				label="Refresh interval"
				description="How often the player count is checked while a game page is open."
				rgOptions={INTERVAL_CHOICES.map((s) => ({ data: s, label: INTERVAL_LABELS[s] }))}
				selectedOption={current.intervalSeconds}
				onChange={(o) => change({ intervalSeconds: o.data })}
			/>
			<ToggleField
				label="Show trend arrow"
				description="An arrow next to the count when it moved at least 1 percent in the last hour."
				checked={current.showArrow}
				onChange={(v) => change({ showArrow: v })}
			/>
			<ToggleField
				label="Show 24 hour panel"
				description="A panel with the last 24 hours opens when you hover or focus the count."
				checked={current.showPanel}
				onChange={(v) => change({ showPanel: v })}
			/>
		</div>
	);
}

const icon = (
	<svg viewBox="0 0 36 36" width="1em" height="1em" fill="currentColor" aria-hidden="true">
		<path d="M13 5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 0 1 0-11Z" />
		<path d="M2.5 30c0-6 4.6-10 10.5-10s10.5 4 10.5 10v1.5h-21Z" />
		<path d="M25 8.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 0 1 0-9Z" />
		<path d="M25.5 21c4.8.3 8 3.4 8 8.5v2h-6.5c.2-3.4-.6-6.8-2.7-9.7c.4-.5.9-.8 1.2-.8Z" />
	</svg>
);

export default async function PluginMain() {
	const g = window as unknown as Slot;
	// Millennium 3.6.3 has no frontend unload hook. Enabling or disabling a
	// plugin reloads Steam's shared JS context (Page.reload, reload_frontend
	// defaults to true in set_plugins_enabled), which fires pagehide here and
	// rebuilds the windows. pagehide is the teardown trigger. A second load in
	// the same context replaces the first one.
	g.__quartzPlayerCountStop?.();

	// Changes made from another place, such as the backend, reach the store
	// here. Other keys, like the stored samples, are ignored.
	const unsubscribeConfig = subscribePluginConfig((key, value) => {
		if (key === SETTINGS_KEY) settings.replace(value);
	});

	// A missing or unreadable value means the defaults.
	let timeout: ReturnType<typeof setTimeout> | undefined;
	try {
		const saved = await Promise.race([
			pluginConfig.get(SETTINGS_KEY),
			new Promise<undefined>((resolve) => {
				timeout = setTimeout(() => resolve(undefined), LOAD_TIMEOUT_MS);
			}),
		]);
		settings.replace(saved);
	} catch (e) {
		console.warn('[quartz-player-count] could not read settings, using defaults', e);
	}
	clearTimeout(timeout);

	const stop = start((appId) => fetchCount({ appId }), settings);
	const teardown = () => {
		stop();
		unsubscribeConfig();
		window.removeEventListener('pagehide', teardown);
		if (g.__quartzPlayerCountStop === teardown) delete g.__quartzPlayerCountStop;
	};
	g.__quartzPlayerCountStop = teardown;
	window.addEventListener('pagehide', teardown);
	console.log('[quartz-player-count] loaded');

	// The build wrapper registers the page only when title, icon and content are all present.
	return { title: 'Quartz Player Count', icon, content: <SettingsPage /> };
}
