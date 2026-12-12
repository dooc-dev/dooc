export const LINK_GRAPH_CSS = `
.link-graph-view { position: relative; min-width: 0; min-height: 0; height: calc(100dvh - 56px); overflow: hidden; user-select: none;
    background-image: radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--doc-fg-3) 26%, transparent) 1px, transparent 1.1px); background-size: 22px 22px; }
.link-graph-view > svg { display: block; width: 100%; height: 100%; }
.link-graph-view[data-panning], .link-graph-view[data-panning] * { cursor: grabbing; }
.lg-tools { position: absolute; bottom: 12px; left: 8px; display: flex; flex-direction: column; overflow: hidden;
    border: 1px solid var(--doc-border); border-radius: 6px; background: var(--doc-panel); box-shadow: 0 1px 4px #0002; }
.lg-tools button { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; background: transparent; color: var(--doc-fg-2); cursor: pointer; }
.lg-tools button + button { border-top: 1px solid var(--doc-border); }
.lg-tools button:is(:hover,:focus-visible) { color: var(--doc-accent); background: var(--doc-bg-2); }
.lg-tools button:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: -2px; }
.lg-tools button:disabled { opacity: .45; }
.lg-tools svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
@media print { .lg-tools { display: none; } }
#preview-panes:has(.link-graph-view) { container: link-graph-workspace / size; }
@container link-graph-workspace (min-height: 1px) {
    .preview-pane .link-graph-view { height: max(1px, calc(100cqh - 56px)); }
}
main:not(.editor-workspace):has(> .link-graph-page:not([hidden])),
#preview-panes .preview-pane:has(.preview-content:not([hidden]) > .link-graph-page) {
    display: flex; flex-direction: column; padding-bottom: 0; }
.pane-resource:has(> .preview-content > .link-graph-page),
.preview-content:not([hidden]):has(> .link-graph-page),
.link-graph-page:not([hidden]), .link-graph-page > .fig { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.link-graph-page > .fig { margin: 0; }
.link-graph-page > .fig > .link-graph-view { flex: 1; height: 0; }
main[data-continuous]:has(> .link-graph-page:not([hidden])),
#preview-panes .preview-pane[data-continuous]:has(.preview-content:not([hidden]) > .link-graph-page) { display: block; }
main[data-continuous] > .link-graph-page, .preview-pane[data-continuous] > .preview-content:has(> .link-graph-page) { height: 100%; }
.reading-section .link-graph-page { height: min(65dvh, 640px); }
body.edit:not([data-editor-page="edit"]):has(#preview-panes:not(.split) .preview-content:not([hidden]) > .link-graph-page)
    #panel:not(:has(> .link-graph-details)) { display: none; }
.lg-edge { fill: none; stroke: color-mix(in srgb, var(--doc-fg-3) 54%, transparent); stroke-width: 1.15; }
.lg-edge.lg-related { stroke: var(--doc-accent); stroke-width: 1.65; }
.lg-node circle { fill: color-mix(in srgb, var(--doc-accent) 22%, var(--doc-bg)); stroke: var(--doc-accent); stroke-width: 1.6; }
.lg-node[data-missing] circle { fill: var(--doc-bg); stroke: var(--doc-danger, #c03d42); stroke-width: 2; stroke-dasharray: 3 2.5; }
.lg-node.lg-related circle { stroke-width: 2.3; }
.lg-node:is(:hover, :focus-within, [data-selected]) circle { stroke-width: 2.6; }
.lg-node:not([data-missing]):is(:hover, :focus-within, [data-selected]) circle { fill: var(--doc-accent); }
.lg-node .lg-action { display: block; box-sizing: border-box; width: 100%; height: 37px; margin: 0; padding: 19px 2px 0;
    overflow: hidden; border: 0; border-radius: 3px; background: transparent; color: var(--doc-fg-2); cursor: pointer;
    font: 500 12px/16px var(--font-sans, sans-serif); text-align: center; text-decoration: none; text-overflow: ellipsis; white-space: nowrap;
    text-shadow: 1px 0 var(--doc-bg), -1px 0 var(--doc-bg), 0 1px var(--doc-bg), 0 -1px var(--doc-bg); }
.lg-node button.lg-action { appearance: none; }
.lg-node .lg-action:hover, .lg-node[data-selected] .lg-action { color: var(--doc-accent); }
.lg-node .lg-action:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: -2px; }
.link-graph-details { display: flex; flex-direction: column; min-height: 0; min-width: 0; overflow: hidden; color: var(--doc-fg); background: var(--doc-bg); font: 13px/1.5 var(--font-sans, sans-serif); }
.link-graph-details header { display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px 10px; border-bottom: 1px solid var(--doc-border); }
.link-graph-details h2 { flex: 1; margin: 0; padding: 2px 0; font: 600 16px/1.4 var(--font-sans, sans-serif); overflow-wrap: anywhere; }
.link-graph-details .lg-close { flex: none; font-size: 20px; line-height: 1; }
.lg-detail-body { display: flex; flex-direction: column; align-items: start; min-height: 0; padding: 12px 16px 20px; overflow: auto; }
.lg-detail-body .lg-file { margin-bottom: 5px; overflow-wrap: anywhere; color: var(--doc-fg-2); }
.lg-detail-body code { padding: 0; background: transparent; }
.lg-detail-body h3 { margin: 18px 0 4px; color: var(--doc-fg-2); font: 600 12px/1.5 var(--font-sans, sans-serif); }
.lg-detail-body p { margin: 5px 0; }
.lg-detail-body .lg-missing-status { color: var(--doc-danger, #c03d42); }
.lg-detail-body ul { width: 100%; margin: 0; padding: 0; list-style: none; }
.lg-detail-body li { margin: 0; padding: 0; border-top: 1px solid var(--doc-border); }
.lg-detail-body a { color: var(--doc-accent); }
.lg-detail-body li :is(a, button) { display: grid; gap: 1px; width: 100%; box-sizing: border-box; padding: 5px 0; border: 0; background: none; cursor: pointer; font: inherit; text-align: start; text-decoration: none; }
.lg-detail-body li button { color: var(--doc-danger, #c03d42); }
.lg-detail-body li :is(span, code) { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.lg-detail-body li code { color: var(--doc-fg-3); font-size: 11px; }
.lg-detail-body li :is(a, button):hover span { text-decoration: underline; }
#panel > .link-graph-details { flex: 1; }
#panel:has(> .link-graph-details) > :not(.link-graph-details, #resize) { display: none; }
body > .link-graph-details { position: fixed; z-index: 30; inset: 0 0 0 auto; width: min(340px, 94vw); border-left: 1px solid var(--doc-border); box-shadow: -4px 0 16px #0002; }
@media (max-width: 820px) {
    body.edit:not([data-editor-page]):has(#preview-panes:not(.split) .preview-content:not([hidden]) > .link-graph-page):not(:has(#panel > .link-graph-details)) { grid-template-rows: minmax(0, 1fr) 0; }
    body.edit[data-editor-page="read"]:has(#panel > .link-graph-details) #panel { display: flex; }
    body.edit[data-editor-page="read"]:has(#panel > .link-graph-details) main.editor-workspace { display: none; }
    body.edit:not([data-editor-page])[data-editor-height="collapsed"]:has(#panel > .link-graph-details) { grid-template-rows: minmax(0, 1fr) 45%; }
}
`;
