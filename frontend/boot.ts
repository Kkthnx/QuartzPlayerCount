// Plugin start and teardown ordering, with the host pieces injected so node
// can test it. The teardown is installed before anything is awaited, so a
// pagehide or a second load during the settings read always finds it.

export type BootDeps = {
	// Takes the previous teardown out of the shared slot, if any.
	takePrevious: () => (() => void) | undefined;
	setSlot: (teardown: () => void) => void;
	clearSlot: (teardown: () => void) => void;
	addPageHide: (fn: () => void) => void;
	removePageHide: (fn: () => void) => void;
	// Resolves when the saved settings are applied. Never rejects.
	loadSettings: () => Promise<void>;
	start: () => () => void;
};

// Resolves true when start ran and false when a pagehide or a newer load
// cancelled this one first, so the caller can skip its own registration.
export async function boot(d: BootDeps): Promise<boolean> {
	d.takePrevious()?.();
	let cancelled = false;
	let stop: (() => void) | null = null;
	const teardown = () => {
		cancelled = true;
		const s = stop;
		stop = null;
		d.removePageHide(teardown);
		d.clearSlot(teardown);
		s?.();
	};
	d.setSlot(teardown);
	d.addPageHide(teardown);
	await d.loadSettings();
	if (cancelled) return false;
	try {
		stop = d.start();
	} catch (e) {
		teardown();
		throw e;
	}
	return true;
}
