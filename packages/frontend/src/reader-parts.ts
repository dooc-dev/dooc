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
export const DOCS_ICON = readerIcon(
    '<path d="M10 5.2c-1.2-1-2.9-1.5-4.7-1.5-.7 0-1.3.6-1.3 1.3v9c0 .7.6 1.3 1.3 1.3 1.8 0 3.5.5 4.7 1.5"/><path d="M10 5.2c1.2-1 2.9-1.5 4.7-1.5.7 0 1.3.6 1.3 1.3v9c0 .7-.6 1.3-1.3 1.3-1.8 0-3.5.5-4.7 1.5Z"/><path d="M10 5.2v11.6"/>',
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
/* The doc tree. Top-level docs are .nav-link with an icon,
   descendants are .nav-tree. --nav-depth is set on the children list (top level's children = 2),
   --nav-pad = where that level's label starts, --nav-line = x of that level's guide line. Each
   item draws a vertical line (the vertical of ├), and only the last item stops it at the row's
   middle to form └. The path down to the current doc is accented.
   The data has no root / child distinction (any doc can have children) — only the look changes
   per level. */
.nav-row { position: relative; display: flex; align-items: center; min-width: 0; }
.nav-row > .nav-link { flex: 1; min-width: 0; padding: 9px 16px; }
.nav-row:has(> a):hover, .nav-row:has(> a.cur, > :focus-visible) { background: var(--c-raised); }
.nav-list > .nav-item { display: grid; grid-template-rows: auto 0fr; transition: grid-template-rows var(--nav-motion); }
.nav-list > .nav-item.open { grid-template-rows: auto 1fr; }
.nav-item > .nav-list { min-height: 0; overflow: hidden; visibility: hidden; transition: visibility 0s 260ms; }
.nav-item.open > .nav-list { visibility: visible; transition-delay: 0s; }
.nav-tree-toggle, [data-root-source] { flex: none; display: flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; margin-right: 6px; padding: 0; background: transparent; border: none;
  border-radius: 4px; color: var(--c-fg-faint); cursor: pointer; }
.nav-tree-toggle:hover, [data-root-source]:hover { color: var(--c-fg); }
.nav-tree-toggle svg { transition: transform var(--nav-motion); }
.nav-tree-toggle[aria-expanded="true"]:not([data-expansion="all"]) svg { transform: rotate(90deg); }
.nav-tree-toggle .nav-chevron-double, .nav-tree-toggle[data-expansion="all"] .nav-chevron-single, .nav-tree-toggle[hidden], #nav-docs[hidden] { display: none; }
.nav-tree-toggle[data-expansion="all"] .nav-chevron-double { display: block; }
body.sidebar-closed [data-nav-root-toggle] { display: none; }
.nav-tree { --nav-pad: calc(48px + (var(--nav-depth, 2) - 2) * 29px);
  --nav-line: calc(var(--nav-pad) - 23px); margin: 0; }
.nav-tree > .nav-item { position: relative; }
.nav-tree > .nav-item:not(:last-child)::before, .nav-tree > .nav-item > .nav-row::before,
.nav-tree > .nav-item:last-child > .nav-row::after, .nav-tree > .nav-item:has(.cur) > .nav-row::after {
  content: ""; position: absolute; z-index: 1; pointer-events: none; left: var(--nav-line);
  background: var(--c-line); }
/* vertical of ├ / └ */
.nav-tree > .nav-item:not(:last-child)::before { top: 0; bottom: 0; width: 1px; z-index: 2; }
.nav-tree > .nav-item:last-child > .nav-row::after, .nav-tree > .nav-item:has(.cur) > .nav-row::after {
  top: 0; height: calc(50% + 1px); width: 1px; z-index: 3; }
/* ─ (up to 6px before the label) */
.nav-tree > .nav-item > .nav-row::before { top: 50%; width: 17px; height: 1px; }
.nav-tree > .nav-item:has(~ .nav-item .cur)::before, .nav-tree > .nav-item:has(.cur) > .nav-row::before,
.nav-tree > .nav-item:has(.cur) > .nav-row::after { background: var(--c-accent); }
.nav-ancestor { --nav-pad: 12px; --nav-line: var(--nav-rail, 21px); }
.nav-list:has(> .nav-ancestor) > .nav-item:not(.nav-ancestor, .nav-placeholder, .nav-new-item) { height: 0; opacity: 0; overflow: hidden; visibility: hidden; }
#nav-groups { --nav-motion: 260ms cubic-bezier(.2, .8, .2, 1); }
body.sidebar-toggling #nav-groups { --nav-motion: 0s; }
#nav-groups :is(.nav-tree-link, .nav-doc-row) { transition: padding-left var(--nav-motion); }
#nav-groups :is(.nav-create, .nav-new) { transition: margin-left var(--nav-motion); }
#nav-groups .nav-item::before, #nav-groups .nav-row::before, #nav-groups .nav-row::after {
  transition: left var(--nav-motion), width var(--nav-motion), height var(--nav-motion), top var(--nav-motion); }
/* A connector changing orientation must stay 1px thick instead of morphing into a rectangle. */
#nav-groups .nav-row::before { transition-property: left, top; }
@media (prefers-reduced-motion: reduce) {
  #nav-groups { --nav-motion: 0s; }
  #sidebar, .nav-item > .nav-list { transition: none; }
}
.nav-ancestor > .nav-tree > .nav-item::before,
.nav-ancestor > .nav-tree > .nav-item > .nav-row::before,
.nav-ancestor > .nav-tree > .nav-item > .nav-row::after { display: none; }
/* One rail reaches the next ancestor, then stops at the selected row. */
.nav-ancestor > .nav-tree > .nav-item:has(~ .nav-item .cur)::before {
  display: block; left: var(--nav-rail, 21px); background: var(--c-accent); }
.nav-root > .nav-ancestor.open > .nav-row::after,
.nav-ancestor > .nav-tree > .nav-ancestor.open > .nav-row::after {
  content: ""; display: block; position: absolute; left: var(--nav-rail, 21px); top: calc(50% + var(--nav-icon-half, 10px)); bottom: 0;
  width: 1px; height: auto; background: var(--c-accent); pointer-events: none; }
.nav-ancestor > .nav-tree > .nav-ancestor > .nav-row::before {
  display: block; left: var(--nav-rail, 21px); top: 0; width: 1px; height: calc(50% - var(--nav-icon-half, 10px)); background: var(--c-accent); }
.nav-ancestor > .nav-tree > .nav-item:has(> .nav-row > a.cur) { --nav-line: var(--nav-rail, 21px); }
.nav-ancestor > .nav-tree > .nav-item:has(> .nav-row > a.cur) > .nav-row::before { display: block; width: calc(42px - var(--nav-rail, 21px)); }
.nav-ancestor > .nav-tree > .nav-item:has(> .nav-row > a.cur) > .nav-row::after { display: block; }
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
