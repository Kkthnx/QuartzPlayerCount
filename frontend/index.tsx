import { callable } from '@steambrew/client';
import { start } from './controller';

const fetchCount = callable<[{ appId: number }], string>('FetchPlayerCount');

type Slot = { __quartzPlayerCountStop?: () => void };

export default async function PluginMain() {
	const g = window as unknown as Slot;
	// Millennium 3.6.3 has no frontend unload hook. Enabling or disabling a
	// plugin reloads Steam's shared JS context (Page.reload, reload_frontend
	// defaults to true in set_plugins_enabled), which fires pagehide here and
	// rebuilds the windows. pagehide is the teardown trigger. A second load in
	// the same context replaces the first one.
	g.__quartzPlayerCountStop?.();

	const stop = start((appId) => fetchCount({ appId }));
	const teardown = () => {
		stop();
		window.removeEventListener('pagehide', teardown);
		if (g.__quartzPlayerCountStop === teardown) delete g.__quartzPlayerCountStop;
	};
	g.__quartzPlayerCountStop = teardown;
	window.addEventListener('pagehide', teardown);
	console.log('[quartz-player-count] loaded');
}
