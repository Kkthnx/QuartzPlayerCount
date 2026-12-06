import { callable } from '@steambrew/client';
import { start } from './controller';

const fetchCount = callable<[{ appId: number }], string>('FetchPlayerCount');

type Slot = { __quartzPlayerCountStop?: () => void };

export default async function PluginMain() {
	const g = window as unknown as Slot;
	// A second load in the same context replaces the first one.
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
