import { callable } from '@steambrew/client';

const ping = callable<[], string>('Ping');

export default async function PluginMain() {
	console.log('[quartz-player-count] loaded');
	ping()
		.then((reply) => console.log('[quartz-player-count] backend replied', reply))
		.catch((err) => console.warn('[quartz-player-count] backend did not answer', err));
}
