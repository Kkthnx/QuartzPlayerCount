// The few rules the stat needs. Steam's own classes carry the layout, so this
// colors the icon, the arrow and the failure state, and styles the panel.
// Colors are Steam's own palette.

const STYLE_ID = 'quartz-player-count-style';

const CSS = `
.quartz-player-count-stat .quartz-pc-icon svg {
	display: block;
	width: 100%;
	height: 100%;
}
.quartz-player-count-stat .quartz-pc-icon {
	color: #acb2b8;
}
.quartz-player-count-stat[data-state="error"] .quartz-pc-value {
	color: #acb2b8;
}
.quartz-player-count-stat .quartz-pc-sr {
	position: absolute;
	width: 1px;
	height: 1px;
	margin: -1px;
	padding: 0;
	overflow: hidden;
	clip: rect(0 0 0 0);
	white-space: nowrap;
	border: 0;
}
.quartz-player-count-stat {
	cursor: default;
}
.quartz-player-count-stat:focus-visible {
	outline: 2px solid #ffffff;
	outline-offset: 2px;
	border-radius: 4px;
}
.quartz-player-count-stat .quartz-pc-arrow {
	display: inline-block;
	width: 0.6em;
	height: 0.6em;
	margin-left: 0.4em;
	vertical-align: baseline;
}
.quartz-player-count-stat .quartz-pc-arrow svg {
	display: block;
	width: 100%;
	height: 100%;
}
.quartz-player-count-stat .quartz-pc-arrow[data-trend="up"] {
	color: #6ccb5f;
}
.quartz-player-count-stat .quartz-pc-arrow[data-trend="down"] {
	color: #e6a23c;
}
.quartz-pc-panel {
	position: fixed;
	z-index: 2147483000;
	box-sizing: border-box;
	width: 256px;
	padding: 10px 12px;
	display: flex;
	flex-direction: column;
	gap: 6px;
	background: #2a3441;
	color: #dcdedf;
	border: 1px solid #3d4854;
	border-radius: 6px;
	box-shadow: 0 8px 16px rgba(0, 0, 0, 0.3);
	font: 12px/1.35 "Motiva Sans", Arial, sans-serif;
	opacity: 0;
	transform: translateY(2px);
}
.quartz-pc-panel[hidden] {
	display: none;
}
.quartz-pc-panel[data-open="true"] {
	opacity: 1;
	transform: none;
	transition: opacity 100ms linear, transform 100ms linear;
}
.quartz-pc-panel-title {
	color: #acb2b8;
}
.quartz-pc-panel-chart {
	color: #66c0f4;
	min-height: 56px;
}
.quartz-pc-panel-chart svg {
	display: block;
	width: 100%;
	height: 56px;
}
.quartz-pc-panel-empty {
	display: flex;
	align-items: center;
	min-height: 56px;
	color: #acb2b8;
}
.quartz-pc-panel-line {
	font-weight: 600;
}
.quartz-pc-panel-line:empty {
	display: none;
}
.quartz-pc-panel-note {
	color: #acb2b8;
}
.quartz-pc-panel-note[hidden] {
	display: none;
}
@media (prefers-reduced-motion: reduce) {
	.quartz-pc-panel,
	.quartz-pc-panel[data-open="true"] {
		transition: none;
		transform: none;
	}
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
