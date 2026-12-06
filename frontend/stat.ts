// The stat element that sits in the play bar next to Play Time. One handle
// owns one element, one style install and one observer.

import { failureNote, formatCount, isFresh, trendOf } from './logic';
import { createPanel, type PanelHandle } from './panel';
import type { StatState } from './loop';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import { statClasses } from './steam';
import { installStyles } from './styles';

export type StatHandle = {
	update: (state: StatState) => void;
	// Re-reads the settings and applies them to this stat at once.
	refresh: () => void;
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

const CLOSE_GRACE_MS = 150;

// The sticky copy of the play bar sits in the tab order at opacity 0 until
// the page scrolls. A stat that cannot be seen must not be a tab stop.
function isShown(el: Element): boolean {
	const view = el.ownerDocument.defaultView;
	if (!view) return true;
	for (let n: Element | null = el; n && n !== el.ownerDocument.body; n = n.parentElement) {
		const c = view.getComputedStyle(n);
		if (c.opacity === '0' || c.visibility === 'hidden' || c.display === 'none') return false;
	}
	return true;
}

function arrow(doc: Document, trend: 'up' | 'down'): HTMLElement {
	const span = doc.createElement('span');
	span.className = 'quartz-pc-arrow';
	span.setAttribute('data-trend', trend);
	span.setAttribute('role', 'img');
	span.setAttribute('aria-label', trend === 'up' ? 'Up from an hour ago' : 'Down from an hour ago');
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', '0 0 10 10');
	svg.setAttribute('aria-hidden', 'true');
	const path = doc.createElementNS(SVG_NS, 'path');
	path.setAttribute('fill', 'currentColor');
	path.setAttribute('d', trend === 'up' ? 'M5 1.5L9.5 8.5H0.5Z' : 'M5 8.5L0.5 1.5H9.5Z');
	svg.appendChild(path);
	span.appendChild(svg);
	return span;
}

// onLost runs when the row is removed from its parent. The owner then destroys
// this handle and looks for the replacement row.
export function mountStat(
	row: Element,
	appId: number,
	onLost?: () => void,
	settings: () => Settings = () => DEFAULT_SETTINGS,
): StatHandle {
	const doc = row.ownerDocument;
	const classes = statClasses();
	if (!classes) return { update() {}, refresh() {}, destroy() {} };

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

	// Exists only while the panel setting is on.
	let panel: PanelHandle | null = null;
	let panelEl: HTMLElement | null = null;
	let closeTimer: ReturnType<typeof setTimeout> | null = null;
	let staleTimer: ReturnType<typeof setTimeout> | null = null;
	let lastState: StatState | null = null;

	const cancelClose = () => {
		if (closeTimer !== null) clearTimeout(closeTimer);
		closeTimer = null;
	};
	const onFocus = () => {
		if (!isShown(root)) {
			root.tabIndex = -1;
			root.blur();
			return;
		}
		show();
	};
	const show = () => {
		cancelClose();
		// Hover on the invisible copy must not open a panel anchored to it.
		if (destroyed || !panel || lastState === null || !isShown(root)) return;
		panel.open();
	};
	const hide = () => {
		cancelClose();
		panel?.close();
	};
	// A short grace lets the pointer cross the gap into the panel. Keyboard
	// focus keeps it open until blur or Escape.
	const leave = () => {
		cancelClose();
		closeTimer = setTimeout(() => {
			closeTimer = null;
			if (!root.matches(':focus-visible')) hide();
		}, CLOSE_GRACE_MS);
	};
	const onKey = (e: KeyboardEvent) => {
		// Escape is handled by the panel while it is open.
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			if (panel?.isOpen()) hide();
			else show();
		}
	};
	// Which copy is visible changes on scroll, with no event of its own. The
	// tab order is settled right before a Tab press moves focus, so it is
	// always current without polling.
	const onDocKey = (e: KeyboardEvent) => {
		if (e.key === 'Tab') root.tabIndex = isShown(root) ? 0 : -1;
	};
	// Turns the interactive part on or off. Off leaves a plain stat with no
	// role, no tab stop, no panel element and no listener that could open one.
	function setPanelEnabled(on: boolean) {
		if (destroyed || on === (panel !== null)) return;
		if (on) {
			const p = createPanel(root, () => Date.now(), (open) => root.setAttribute('aria-expanded', String(open)));
			panel = p;
			root.setAttribute('role', 'button');
			root.setAttribute('aria-expanded', 'false');
			root.setAttribute('aria-describedby', p.id);
			root.setAttribute('aria-controls', p.id);
			root.tabIndex = isShown(root) ? 0 : -1;
			doc.addEventListener('keydown', onDocKey, true);
			root.addEventListener('mouseenter', show);
			root.addEventListener('mouseleave', leave);
			root.addEventListener('focus', onFocus);
			root.addEventListener('blur', hide);
			root.addEventListener('keydown', onKey);
			panelEl = doc.getElementById(p.id);
			panelEl?.addEventListener('mouseenter', cancelClose);
			panelEl?.addEventListener('mouseleave', leave);
			if (lastState) p.setState(lastState);
		} else {
			const p = panel as PanelHandle;
			cancelClose();
			doc.removeEventListener('keydown', onDocKey, true);
			root.removeEventListener('mouseenter', show);
			root.removeEventListener('mouseleave', leave);
			root.removeEventListener('focus', onFocus);
			root.removeEventListener('blur', hide);
			root.removeEventListener('keydown', onKey);
			panelEl?.removeEventListener('mouseenter', cancelClose);
			panelEl?.removeEventListener('mouseleave', leave);
			panelEl = null;
			panel = null;
			if (root.matches(':focus')) root.blur();
			p.destroy();
			for (const a of ['role', 'tabindex', 'aria-expanded', 'aria-describedby', 'aria-controls']) root.removeAttribute(a);
		}
	}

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

	// Sets the value text and the arrow. The arrow needs a fresh count, so a
	// timer re-renders once the count turns stale and the arrow goes away.
	function render(state: StatState) {
		if (staleTimer !== null) clearTimeout(staleTimer);
		staleTimer = null;
		root.setAttribute('data-state', state.status);
		root.removeAttribute('title');
		if (panel) root.tabIndex = isShown(root) ? 0 : -1;
		const text = doc.createTextNode(
			state.status === 'ok' && state.count !== null
				? formatCount(state.count, navigator.language)
				: state.status === 'error'
					? '–'
					: '…',
		);
		const nodes: Node[] = [text];
		// With the panel on, the panel says when the last good count arrived. With
		// it off, a bare dash would hide that, so the same facts go into the title
		// and into hidden text. Hidden text, not aria-label, because a plain div has
		// no role that a screen reader reads a label from.
		if (state.status === 'error' && !panel) {
			const note = failureNote(state.count, state.lastGood, Date.now(), navigator.language);
			root.title = note;
			const dash = doc.createElement('span');
			dash.setAttribute('aria-hidden', 'true');
			dash.textContent = text.data;
			const hidden = doc.createElement('span');
			hidden.className = 'quartz-pc-sr';
			hidden.textContent = note;
			nodes.splice(0, 1, dash, hidden);
		}
		if (state.status === 'ok' && state.count !== null) {
			const nowMs = Date.now();
			const { intervalSeconds: interval, showArrow } = settings();
			if (showArrow && isFresh(state.lastGood, nowMs, interval)) {
				const trend = trendOf(state.samples, nowMs / 1000);
				if (trend) nodes.push(arrow(doc, trend));
				const left = (state.lastGood as number) + 2 * interval * 1000 - nowMs;
				staleTimer = setTimeout(() => {
					staleTimer = null;
					if (!destroyed && lastState) render(lastState);
				}, left + 50);
			}
		}
		value.replaceChildren(...nodes);
	}

	setPanelEnabled(settings().showPanel);

	return {
		update(state) {
			if (destroyed) return;
			lastState = state;
			render(state);
			panel?.setState(state);
		},
		refresh() {
			if (destroyed) return;
			setPanelEnabled(settings().showPanel);
			// Draws again so the arrow switch and the freshness window follow the
			// new settings, and the stale timer is set from the new interval.
			if (lastState) render(lastState);
		},
		destroy() {
			if (destroyed) return;
			setPanelEnabled(false);
			destroyed = true;
			cancelClose();
			if (staleTimer !== null) clearTimeout(staleTimer);
			staleTimer = null;
			observer.disconnect();
			root.remove();
			// Another stat in the same document may still need the style.
			if (!doc.querySelector('[' + MARK + ']')) removeStyles();
		},
	};
}
