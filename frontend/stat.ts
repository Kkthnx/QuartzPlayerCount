// The stat element that sits in the play bar next to Play Time. One handle
// owns one element, one style install and one observer.

import { formatCount } from './logic';
import type { StatState } from './loop';
import { statClasses } from './steam';
import { installStyles } from './styles';

export type StatHandle = {
	update: (state: StatState) => void;
	destroy: () => void;
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const MARK = 'data-quartz-player-count';

function icon(doc: Document, cls: string): HTMLElement {
	const wrap = doc.createElement('div');
	wrap.className = `${cls} quartz-pc-icon`;
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', '0 0 36 36');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const d = [
		'M13 5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 0 1 0-11Z',
		'M2.5 30c0-6 4.6-10 10.5-10s10.5 4 10.5 10v1.5h-21Z',
		'M25 8.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 0 1 0-9Z',
		'M25.5 21c4.8.3 8 3.4 8 8.5v2h-6.5c.2-3.4-.6-6.8-2.7-9.7c.4-.5.9-.8 1.2-.8Z',
	];
	for (const p of d) {
		const path = doc.createElementNS(SVG_NS, 'path');
		path.setAttribute('fill', 'currentColor');
		path.setAttribute('d', p);
		svg.appendChild(path);
	}
	wrap.appendChild(svg);
	return wrap;
}

function timeText(ms: number): string {
	try {
		return new Date(ms).toLocaleTimeString(navigator.language, { hour: 'numeric', minute: '2-digit' });
	} catch {
		return new Date(ms).toLocaleTimeString();
	}
}

// onLost runs when the row is removed from its parent. The owner then destroys
// this handle and looks for the replacement row.
export function mountStat(row: Element, appId: number, onLost?: () => void): StatHandle {
	const doc = row.ownerDocument;
	const classes = statClasses();
	if (!classes) return { update() {}, destroy() {} };

	let destroyed = false;
	const removeStyles = installStyles(doc);

	const root = doc.createElement('div');
	root.className = `${classes.GameStat} quartz-player-count-stat`;
	root.setAttribute(MARK, String(appId));
	root.setAttribute('data-state', 'loading');

	const right = doc.createElement('div');
	right.className = classes.GameStatRight;
	const label = doc.createElement('div');
	label.className = classes.PlayBarLabel;
	label.textContent = 'Players';
	const value = doc.createElement('div');
	value.className = `${classes.PlayBarDetailLabel} quartz-pc-value`;
	value.textContent = '\u2026';
	right.append(label, value);
	root.append(icon(doc, classes.GameStatIcon), right);
	row.appendChild(root);

	// Steam may re-render and drop the element, or replace the row. Both are
	// child list changes, so the observer watches the row and the row's
	// parent, one level each and nothing deeper.
	const observer = new MutationObserver(() => {
		if (destroyed) return;
		if (!row.isConnected || row.parentElement !== parent) {
			onLost?.();
			return;
		}
		if (root.parentElement !== row) row.appendChild(root);
	});
	const parent = row.parentElement;
	observer.observe(row, { childList: true });
	if (parent) observer.observe(parent, { childList: true });

	return {
		update(state) {
			if (destroyed) return;
			root.setAttribute('data-state', state.status);
			if (state.status === 'ok' && state.count !== null) {
				value.textContent = formatCount(state.count, navigator.language);
				root.removeAttribute('title');
			} else if (state.status === 'error') {
				value.textContent = '\u2013';
				root.title =
					state.lastGood !== null && state.count !== null
						? `Last count ${formatCount(state.count, navigator.language)} at ${timeText(state.lastGood)}`
						: 'Player count is not available right now.';
			} else {
				value.textContent = '\u2026';
				root.removeAttribute('title');
			}
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			observer.disconnect();
			root.remove();
			// Another stat in the same document may still need the style.
			if (!doc.querySelector('[' + MARK + ']')) removeStyles();
		},
	};
}
