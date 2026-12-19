import { escapeHtml } from "../../engine/src/core/escape-html.js";

// Maps the reader's --c-* palette onto the body's --doc-* tokens. Unmapped tokens use defaults.
export const DOC_FROM_C = `
--doc-bg:var(--c-bg0); --doc-bg-2:var(--c-bg1); --doc-bg-3:var(--c-surface);
--doc-panel:var(--c-surface); --doc-panel-2:var(--c-raised); --doc-rail:var(--c-bg1);
--doc-border:var(--c-line-soft); --doc-border-2:var(--c-line);
--doc-fg:var(--c-fg); --doc-fg-2:var(--c-fg-muted); --doc-fg-3:var(--c-fg-faint);
--doc-accent:var(--c-accent); --doc-ok:var(--c-ok); --doc-warn:var(--c-warn);
--doc-danger:var(--c-danger); --doc-info:var(--c-info);`;

export const readerIcon = (paths: string, size = 18): string =>
    `<svg class="nav-icon" viewBox="0 0 20 20" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const DISCLOSURE_ICON = readerIcon(
    '<path class="nav-chevron-right" d="M8 5.5 12.5 10 8 14.5"/>' +
        '<path class="nav-chevron-down" d="M5.5 8 10 12.5 14.5 8"/>' +
        '<path class="nav-chevron-double" d="M5.5 5 10 9.5 14.5 5M5.5 10.5 10 15 14.5 10.5"/>',
    14,
);
export const DOCS_ICON = readerIcon(
    '<g class="nav-book-pages"><path d="M10 5.2c-1.2-1-2.9-1.5-4.7-1.5-.7 0-1.3.6-1.3 1.3v9c0 .7.6 1.3 1.3 1.3 1.8 0 3.5.5 4.7 1.5"/><path d="M10 5.2c1.2-1 2.9-1.5 4.7-1.5.7 0 1.3.6 1.3 1.3v9c0 .7-.6 1.3-1.3 1.3-1.8 0-3.5.5-4.7 1.5Z"/></g><path d="M10 5.2v11.6"/>',
);

export const readerNavLink = (
    title: string,
    href: string,
    icon: string,
    depth: number,
    selected = false,
): string => {
    const label = escapeHtml(title);
    return `<a class="${depth === 0 ? "nav-link" : "nav-tree-link"}${selected ? " cur" : ""}" href="${escapeHtml(href)}" title="${label}">${icon}<span class="nav-label">${label}</span></a>`;
};

export const READER_NAV_CSS = `
.nav-link { position: relative; display: flex; align-items: center; gap: 14px; padding: 10px 16px;
  color: var(--c-fg-muted); text-decoration: none; background: transparent; border: none;
  font: inherit; text-align: left; cursor: pointer; min-width: 0; }
.nav-link::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 2px;
  background: transparent; transition: background 120ms ease-out; }
.nav-link:hover { color: var(--c-fg); }
.nav-link:hover::before { background: var(--c-line); }
.nav-link.cur { color: var(--c-fg); }
.nav-link.cur::before { background: var(--c-accent); }
.nav-icon { flex: none; }
.nav-row :is(svg.nav-icon, .doc-icon-frame) { translate: 0 1px; }
.workspace-icon { width: 18px; height: 18px; object-fit: contain; }
.nav-label { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@property --nav-progress { syntax: "<length>"; inherits: false; initial-value: 0px; }
#sidebar [data-nav-loading], #sidebar #site-title[data-nav-loading] { color: var(--c-fg); text-decoration: none; }
@supports (background-clip: text) {
  #sidebar [data-nav-loading], #sidebar #site-title[data-nav-loading] { color: transparent; background-color: var(--c-fg); background-clip: text; }
  #sidebar :is([data-nav-loading="pending"], [data-nav-loading="bytes"], [data-nav-loading="finishing"]) { background-image: linear-gradient(to right, var(--c-accent) var(--nav-progress), var(--c-fg) var(--nav-progress)); }
}
#sidebar [data-nav-loading="complete"], #sidebar #site-title[data-nav-loading="complete"] { color: var(--c-accent); background: none; }
#sidebar a:not(.cur) [data-nav-loading="complete"], #sidebar #site-title:not(.cur)[data-nav-loading="complete"] { color: inherit; }
@media (prefers-reduced-motion: reduce) {
  #sidebar [data-nav-loading] { animation: none; transition: none; }
}
@media (forced-colors: active) {
  #sidebar [data-nav-loading], #sidebar #site-title[data-nav-loading] { color: LinkText; background: none; animation: none; transition: none; }
}
/* Indent each level of the document tree and accent the path to the current page. */
.nav-row { position: relative; display: flex; align-items: center; min-width: 0; }
.nav-row > .nav-link { flex: 1; min-width: 0; padding: 9px 16px; }
.nav-row:has(> a):hover, .nav-row:has(> a.cur, > :focus-visible) { --nav-row-surface: var(--c-raised); background: var(--nav-row-surface); }
.nav-list > .nav-item { display: grid; grid-template-rows: auto 0fr; transition: grid-template-rows var(--nav-motion); }
.nav-list > .nav-item.open { grid-template-rows: auto 1fr; }
.nav-item > .nav-list { min-height: 0; overflow: hidden; visibility: hidden; transition: visibility 0s 260ms; }
.nav-item.open > .nav-list { visibility: visible; transition-delay: 0s; }
.nav-tree-toggle, [data-root-source] { flex: none; display: flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; margin-right: 6px; padding: 0; background: transparent; border: none;
  border-radius: 4px; color: var(--c-fg-faint); cursor: pointer; }
.nav-tree-toggle:is(:hover, :focus-visible), [data-root-source]:hover { color: var(--c-fg); }
.nav-tree-toggle[hidden], #nav-docs[hidden] { display: none; }
/* Swap strokes in place, including when a descendant changes the parent indicator. */
.nav-chevron-down, .nav-chevron-double { display: none; }
:where(.nav-tree-toggle[aria-expanded="true"], details[open] > summary) .nav-chevron-right { display: none; }
:where(.nav-tree-toggle[aria-expanded="true"], details[open] > summary) .nav-chevron-down { display: block; }
.nav-tree-toggle[data-expansion="all"] .nav-chevron-down { display: none; }
.nav-tree-toggle[data-expansion="all"] .nav-chevron-double { display: block; }
body.sidebar-closed [data-nav-root-toggle] { display: none; }
#nav-groups { --nav-motion: 260ms cubic-bezier(.2, .8, .2, 1); }
.nav-tree { --nav-pad: min(calc(var(--nav-tree-start, 48px) + (var(--nav-depth, 2) - 2) * 29px), max(24px, var(--nav-available-width, 100%) - 96px));
  --nav-line: calc(var(--nav-pad) - 23px); margin: 0; }
.nav-tree > .nav-item { position: relative; }
.nav-tree > .nav-item:not(:last-child)::before {
  content: ""; position: absolute; pointer-events: none; z-index: 1; left: var(--nav-line); top: 0; bottom: 0;
  width: 1px; background: var(--c-line); }
.nav-tree > .nav-item:has(~ .nav-item .cur)::before { z-index: 3; background: var(--c-accent); }
.nav-tree > .nav-item > .nav-row::before {
  content: ""; position: absolute; pointer-events: none; z-index: 2; left: var(--nav-line); top: 0;
  box-sizing: border-box; width: var(--nav-branch, 17px); height: calc(var(--nav-junction, 50%) + 1px); border: solid var(--c-line); border-width: 0 0 1px 1px; }
.nav-tree > .nav-item:has(.cur) > .nav-row::before { z-index: 4; border-color: var(--c-accent); }

/* The icon and both halves of a branch follow the same animated coordinate. */
@property --nav-icon-x { syntax: "<length>"; inherits: true; initial-value: 25px; }
#nav-docs { --nav-pad: 16px; --nav-icon-half: 9px; --nav-row-surface: var(--c-bg1); }
#nav-docs .nav-item {
  grid-template-columns: minmax(0, 1fr);
  --nav-icon-x: calc(var(--nav-pad) + var(--nav-icon-half));
  --nav-icon-start: calc(var(--nav-icon-x) - var(--nav-icon-half));
  --nav-stem: calc(var(--nav-icon-x) - .5px); }
#nav-docs .nav-item.nav-in-view {
  transition: grid-template-rows var(--nav-motion), --nav-icon-x var(--sidebar-motion); }
#nav-docs .nav-item:not(.nav-in-view),
#nav-docs .nav-item:not(.nav-in-view) > .nav-list { transition: none; }
#nav-docs .nav-item:not(.nav-in-view, .open) > .nav-list[inert] { display: none; }
/* Skip offscreen rows as a unit, keeping the visible row and its guide in one paint layer. */
#nav-docs .nav-item[data-doc-id]:not(.nav-in-view, .open, :has(.nav-drop-preview)) {
  content-visibility: auto; contain-intrinsic-block-size: calc(1lh + 18px); }
#nav-docs .nav-tree > .nav-item[data-doc-id]:not(.nav-in-view, .open) {
  contain-intrinsic-block-size: calc(1lh + 12px); }
#nav-docs .nav-item[data-doc-id]:not(.nav-in-view, .open):has(> .nav-doc-row) {
  contain-intrinsic-block-size: 38px; }
#nav-docs .nav-tree { --nav-line: var(--nav-stem); --nav-icon-half: 7.5px; }
#nav-docs .nav-row { --nav-branch: max(1px, calc(var(--nav-icon-x) - var(--nav-line))); --nav-junction: calc(50% + .5px); }
#nav-docs .nav-ancestor, body.sidebar-closed #nav-docs .nav-item { --nav-icon-x: 25.5px; }
#nav-docs .nav-row:not(.nav-doc-row) > a, #nav-docs .nav-doc-row { padding-left: var(--nav-icon-start); }
#nav-docs .open:has(> .nav-tree > .nav-item) > .nav-row::after {
  content: ""; position: absolute; pointer-events: none; z-index: 2; left: var(--nav-stem); top: var(--nav-junction); bottom: 0;
  width: 1px; background: var(--c-line); }
#nav-docs .open:has(> .nav-tree .cur) > .nav-row::after { z-index: 4; background: var(--c-accent); }
/* Let the guide touch the book outline and keep it behind transparent custom artwork. */
#nav-docs .nav-doc-icon > *, #nav-docs .nav-row > a > :is(.nav-icon, .doc-icon-frame) { z-index: 5; }
#nav-docs :is(.nav-doc-icon, .nav-row > a) > :is(.doc-icon-frame, .nav-icon):not(:has(> .nav-book-pages)) { background-color: var(--nav-icon-surface, var(--nav-row-surface)); }
#nav-docs .nav-book-pages { fill: var(--nav-icon-surface, var(--nav-row-surface)); }
#nav-groups :is(.nav-create, .nav-new) { transition: margin-left var(--nav-motion); }
@media (prefers-reduced-motion: reduce) {
  #nav-groups { --nav-motion: 0s; }
  #sidebar, .nav-item > .nav-list { transition: none; }
}
.nav-tree-link { position: relative; flex: 1; min-width: 0; display: flex; align-items: center;
  padding: 6px 8px 6px var(--nav-pad); color: var(--c-fg-muted); font-size: 13px; text-decoration: none; }
.nav-tree-link:hover:not(.cur) { color: var(--c-fg); }
/* The accented guide line marks the current doc, so no left-edge vertical bar (the top-level
   marker). */
.nav-tree-link.cur { color: var(--c-fg); }
/* Doc-specific icon (icons/<id>.svg, 1:1). Top level: in place of the book icon; descendants:
   before the label */
img.doc-icon { flex: none; width: 18px; height: 18px; object-fit: contain; }
.doc-icon-frame { position: relative; display: inline-flex; flex: none; width: 18px; height: 18px; }
.doc-icon-frame > img { width: 100%; height: 100%; }
.nav-tree-link > .doc-icon-frame, .nav-tree-link > .nav-icon { width: 15px; height: 15px; margin-right: 7px; }
.nav-row > a.cur :is(.nav-icon, .doc-icon-frame), .nav-doc-row:has(> a.cur) > .nav-doc-icon { color: var(--c-accent); }
`;

export const READER_PROSE_CSS = `
article, article * { font-weight: 400; }
h1, h2, h3, h4, h5, h6 { font-weight: 400; }
article h1 { font-size: 26px; margin: 0 0 2px; }
article h1[id] { margin: 40px 0 12px; border-left: 3px solid var(--doc-accent); padding-left: 12px; }
article :is(h1, h2, h3, h4, h5, h6):has(> .section-copy) { position: relative; padding-right: 64px; }
.section-copy, .section-fold { position: absolute; right: 0; top: 0; display: flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 0; border: 0; border-radius: 4px; background: transparent;
  color: var(--c-fg-faint); cursor: pointer; }
.section-copy:hover, .section-copy:focus-visible, .section-fold:hover, .section-fold:focus-visible { background: var(--c-raised); color: var(--c-fg); }
.section-copy svg, .section-fold svg { flex: none; width: 16px; height: 16px; }
.section-fold { right: 32px; }
.section-fold[aria-expanded="false"] svg { transform: rotate(-90deg); }
[data-section-hidden] { display: none !important; }
.section-copy .ic-ok, .section-copy.ok svg:not(.ic-ok), .section-copy.error svg { display: none; }
.section-copy.ok .ic-ok { display: block; color: var(--doc-ok); }
.section-copy.error::after { content: "!"; color: var(--c-danger); }
article h2 { font-size: 20px; margin-top: 32px; margin-bottom: 8px; border-bottom: 1px solid
  color-mix(in srgb, currentColor 20%, transparent); padding-bottom: 3px; }
article h3 { font-size: 16px; margin-top: 24px; margin-bottom: 4px; }
article h4 { font-size: 15px; margin-top: 20px; margin-bottom: 4px; }
article h5 { font-size: 14px; margin-top: 16px; margin-bottom: 4px; }
article h6 { font-size: 13px; margin-top: 12px; margin-bottom: 4px; color: var(--doc-fg-2); }
article > :is(h1, h2, h3, h4, h5, h6)[id]:first-child, .doc-title + :is(h1, h2, h3, h4, h5, h6)[id] { margin-top: 0; }
:is(h2, h3, h4, h5, h6)[id] { scroll-margin-top: 12px; }
p { margin: 8px 0; }
ul, ol { margin: 4px 0; }
li { margin: 0; }
li > ul, li > ol { margin: 0; }
.fullname { opacity: .7; margin-bottom: 8px; }
code { background: color-mix(in srgb, currentColor 10%, transparent);
  padding: 1px 5px; border-radius: 4px; font-size: .9em; font-family: var(--doc-mono); }
:not(pre) > code { white-space: break-spaces; }
pre { background: color-mix(in srgb, currentColor 6%, transparent);
  padding: 10px 14px; overflow-x: auto; line-height: 1.5; font-family: var(--doc-mono); }
pre code { background: none; padding: 0; font-size: 13.5px; }
`;

export const READER_QUOTE_CSS = `
article strong { font-weight: 700; }
article em { font-style: italic; }
article blockquote { margin: 16px 0; padding: 4px 16px; border-left: 3px solid var(--doc-border-2); color: var(--doc-fg-2); }
article blockquote > :first-child { margin-top: 0; }
article blockquote > :last-child { margin-bottom: 0; }
`;

export const READER_CODE_FRAME_CSS = `
.codeblk { position: relative; margin: 12px 0; border: 2px solid var(--doc-border); border-top: 0; }
.codeblk > pre { margin: 0; background: transparent; padding: 8px 12px 6px; }
.codeblk-head { position: absolute; top: 0; left: -2px; right: -2px; transform: translateY(-50%);
  display: flex; align-items: center; gap: 4px; cursor: pointer; }
.codeblk-head::before, .codeblk-head::after, .codeblk-lang::before { content: ""; border-top: 2px solid var(--doc-border); }
.codeblk-head::before { flex: 1; min-width: 12px; }
.codeblk-head::after { order: 2; flex: 0 0 8px; }
.codeblk-lang { order: -1; display: flex; align-items: center; gap: 4px;
  font-family: var(--doc-mono); font-size: 11px; color: var(--doc-fg-2); }
.codeblk-lang::before { flex: 0 0 8px; }
.codeblk-filename { margin: 0; min-width: 0; max-width: 70%;
  font-family: var(--doc-mono); font-size: 11px; color: var(--doc-fg-2);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;

export const READER_TABLE_CSS = `
table { border-collapse: collapse; }
th, td { border: 1px solid color-mix(in srgb, currentColor 25%, transparent); padding: 4px 10px; }
th { text-align: start; }
article thead th { background: var(--doc-bg-2); color: var(--doc-fg-2); font-weight: 500; }
`;
