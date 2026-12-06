// The few rules the stat needs. Steam's own classes carry the layout, so this
// only colors the icon and the failure state. Colors come from the skin's
// variables and fall back to Steam's own greys.

const STYLE_ID = 'quartz-player-count-style';

const CSS = `
.quartz-player-count-stat .quartz-pc-icon svg {
	display: block;
	width: 100%;
	height: 100%;
}
.quartz-player-count-stat .quartz-pc-icon {
	color: var(--q-text-secondary, #acb2b8);
}
.quartz-player-count-stat[data-state="error"] .quartz-pc-value {
	color: var(--q-text-secondary, #8b929a);
}
`;

// Adds the style element to a document. Returns a function that removes it.
export function installStyles(doc: Document): () => void {
	let el = doc.getElementById(STYLE_ID);
	if (!el) {
		el = doc.createElement('style');
		el.id = STYLE_ID;
		el.textContent = CSS;
		(doc.head || doc.documentElement).appendChild(el);
	}
	const mine = el;
	return () => mine.remove();
}
