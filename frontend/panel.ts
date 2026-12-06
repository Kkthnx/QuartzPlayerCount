// The 24 hour panel for one stat. It lives in the same document as the stat,
// is positioned against the stat and kept inside the window, and owns its
// own listeners and timer, all released by close() or destroy().

import { formatCount, peakOf, placePanel, relativeTime, sparklinePath, sparklinePoints, windowSamples } from './logic';
import type { StatState } from './loop';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CHART_W = 232;
const CHART_H = 56;
const EDGE_MARGIN = 8;
const GAP = 8;
const TICK_MS = 1000;

export type PanelHandle = {
	id: string;
	open: () => void;
	close: () => void;
	isOpen: () => boolean;
	// Re-renders when the state changes. Cheap when the panel is closed.
	setState: (state: StatState) => void;
	destroy: () => void;
};

let counter = 0;

// onToggle reports every open or close, including Escape handled here.
export function createPanel(anchor: HTMLElement, now: () => number, onToggle?: (open: boolean) => void): PanelHandle {
	const doc = anchor.ownerDocument;
	const view = doc.defaultView;
	const id = `quartz-pc-panel-${++counter}`;
	let state: StatState | null = null;
	let opened = false;
	let destroyed = false;
	let tick: ReturnType<typeof setInterval> | null = null;

	const el = doc.createElement('div');
	el.id = id;
	el.className = 'quartz-pc-panel';
	el.setAttribute('role', 'tooltip');
	el.hidden = true;

	const title = doc.createElement('div');
	title.className = 'quartz-pc-panel-title';
	title.textContent = 'Players, last 24 hours';
	const chart = doc.createElement('div');
	chart.className = 'quartz-pc-panel-chart';
	const peak = doc.createElement('div');
	peak.className = 'quartz-pc-panel-line';
	const note = doc.createElement('div');
	note.className = 'quartz-pc-panel-note';
	const updated = doc.createElement('div');
	updated.className = 'quartz-pc-panel-note';
	el.append(title, chart, peak, note, updated);
	doc.body.appendChild(el);

	function renderUpdated() {
		if (state?.lastGood == null) {
			updated.textContent = 'Not updated yet';
			return;
		}
		updated.textContent = `Updated ${relativeTime((now() - state.lastGood) / 1000, navigator.language)}`;
	}

	function render() {
		const seconds = now() / 1000;
		const samples = state?.samples ?? [];
		const inWindow = windowSamples(samples, seconds);
		chart.replaceChildren();
		if (inWindow.length < 2) {
			const empty = doc.createElement('div');
			empty.className = 'quartz-pc-panel-empty';
			empty.textContent = 'Collecting data, check back later';
			chart.appendChild(empty);
			peak.textContent = '';
		} else {
			const svg = doc.createElementNS(SVG_NS, 'svg');
			svg.setAttribute('viewBox', `0 0 ${CHART_W} ${CHART_H}`);
			svg.setAttribute('aria-hidden', 'true');
			svg.setAttribute('focusable', 'false');
			const path = doc.createElementNS(SVG_NS, 'path');
			path.setAttribute('d', sparklinePath(samples, seconds, CHART_W, CHART_H, 3));
			path.setAttribute('fill', 'none');
			path.setAttribute('stroke', 'currentColor');
			path.setAttribute('stroke-width', '1.5');
			path.setAttribute('stroke-linejoin', 'round');
			path.setAttribute('stroke-linecap', 'round');
			svg.appendChild(path);
			const pts = sparklinePoints(samples, seconds, CHART_W, CHART_H, 3);
			const last = pts[pts.length - 1];
			const dot = doc.createElementNS(SVG_NS, 'circle');
			dot.setAttribute('cx', String(last.x));
			dot.setAttribute('cy', String(last.y));
			dot.setAttribute('r', '2.5');
			dot.setAttribute('fill', 'currentColor');
			svg.appendChild(dot);
			chart.appendChild(svg);
			const p = peakOf(samples, seconds);
			peak.textContent = p === null ? '' : `Peak ${formatCount(p, navigator.language)}`;
		}
		if (state?.status === 'error') {
			note.hidden = false;
			note.textContent =
				state.count !== null
					? `Could not update. Last count ${formatCount(state.count, navigator.language)}.`
					: 'Player count is not available right now.';
		} else {
			note.hidden = true;
			note.textContent = '';
		}
		renderUpdated();
	}

	// Below the stat when it fits, above when it does not and there is more
	// room there, then shifted sideways to stay inside the window.
	function place() {
		const vw = view?.innerWidth ?? doc.documentElement.clientWidth;
		const vh = view?.innerHeight ?? doc.documentElement.clientHeight;
		const pos = placePanel(anchor.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, vw, vh, GAP, EDGE_MARGIN);
		el.style.top = `${Math.round(pos.top)}px`;
		el.style.left = `${Math.round(pos.left)}px`;
	}

	const onEscape = (e: KeyboardEvent) => {
		if (e.key !== 'Escape' || !opened) return;
		e.stopPropagation();
		close();
	};
	const onMove = () => {
		if (opened) place();
	};

	function open() {
		if (destroyed || opened) return;
		opened = true;
		render();
		el.hidden = false;
		place();
		// Reading layout commits the hidden start state so the fade runs.
		void el.offsetWidth;
		el.setAttribute('data-open', 'true');
		doc.addEventListener('keydown', onEscape, true);
		doc.addEventListener('scroll', onMove, true);
		view?.addEventListener('resize', onMove);
		tick = setInterval(renderUpdated, TICK_MS);
		onToggle?.(true);
	}

	function close() {
		if (!opened) return;
		opened = false;
		el.removeAttribute('data-open');
		el.hidden = true;
		doc.removeEventListener('keydown', onEscape, true);
		doc.removeEventListener('scroll', onMove, true);
		view?.removeEventListener('resize', onMove);
		if (tick !== null) clearInterval(tick);
		tick = null;
		onToggle?.(false);
	}

	return {
		id,
		open,
		close,
		isOpen: () => opened,
		setState(next) {
			state = next;
			if (opened && !destroyed) {
				render();
				place();
			}
		},
		destroy() {
			if (destroyed) return;
			close();
			destroyed = true;
			el.remove();
		},
	};
}
