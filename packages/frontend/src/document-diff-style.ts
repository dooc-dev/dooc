import {
    DOC_FROM_C,
    READER_CODE_FRAME_CSS,
    READER_NAV_CSS,
    READER_PROSE_CSS,
    READER_QUOTE_CSS,
    READER_TABLE_CSS,
} from "./reader-parts.js";
import { SCROLLBAR_CSS } from "./scrollbars.js";
import { DARK_C, LIGHT_C } from "./theme-picker.js";

export const DOCUMENT_DIFF_CSS = `
:root { ${LIGHT_C} ${DOC_FROM_C}
  --review-line:24px;
  --font-sans:"IBM Plex Sans JP",-apple-system,"Segoe UI","Hiragino Sans","Noto Sans JP","Noto Sans CJK JP","Yu Gothic UI",Meiryo,sans-serif;
  --doc-mono:"UDEV Gothic","SFMono-Regular",Consolas,"Liberation Mono","DejaVu Sans Mono",var(--font-sans); }
@media screen and (prefers-color-scheme:dark) { :root:not([data-theme=light]) { ${DARK_C} } }
@media screen { :root[data-theme=dark] { ${DARK_C} } }
${SCROLLBAR_CSS}
${READER_NAV_CSS}
${READER_PROSE_CSS}
${READER_QUOTE_CSS}
${READER_TABLE_CSS}
${READER_CODE_FRAME_CSS}
* { box-sizing:border-box; }
body { margin:0; background:var(--c-bg0); color:var(--c-fg); font:14px/1.6 var(--font-sans); overflow-wrap:anywhere; }
body.all { display:grid; grid-template-columns:min(260px,36%) minmax(0,1fr); }
main { min-width:0; padding:clamp(12px,3vw,36px); }
@media screen {
  main { height:100dvh; overflow:auto; overflow-anchor:none; scrollbar-gutter:stable; }
  main::after { content:""; display:block; height:85dvh; }
  .only main { padding-inline:max(clamp(12px,3vw,36px),calc(50% - 45rem + 36px)); }
}
:focus-visible { outline:2px solid var(--c-accent); outline-offset:-2px; }
#sidebar { position:sticky; top:0; height:100dvh; overflow:auto; border-inline-end:1px solid var(--c-line); background:var(--c-bg1); }
#sidebar-head { border-bottom:1px solid var(--c-line); }
#sidebar-head a { font-weight:600; }
#nav-groups { padding-block:8px; }
#nav-groups .nav-item { display:block; }
#sidebar .nav-row { padding-right:6px; }
#sidebar summary { list-style:none; cursor:pointer; }
#sidebar summary::-webkit-details-marker { display:none; }
#sidebar .nav-tree-toggle { width:18px; height:20px; margin:0; }
#sidebar .nav-row > a { min-height:34px; color:var(--state,var(--c-fg-faint)); }
#sidebar .nav-row[data-state]:not([data-state=unchanged]) > a { font-weight:550; }
#sidebar .nav-row:hover, #sidebar .nav-row:focus-within { background:var(--c-raised); }
[data-state=added], [data-state=moved-to] { --state:var(--c-ok); }
[data-state=modified] { --state:light-dark(#a34408,#ffa15b); }
[data-state=deleted] { --state:var(--c-danger); }
[data-state=moved-from] { --state:var(--c-fg-muted); }
.state { color:var(--state,var(--c-fg-faint)); font-size:12px; }
.nav-row > .state { font:600 14px/1 var(--doc-mono); padding-inline:4px; }
[data-state=renamed] { --state:var(--c-info); }
.report-tools { display:flex; flex-wrap:wrap; align-items:center; border-bottom:1px solid var(--c-line); margin-bottom:16px; padding-bottom:14px; gap:10px 18px; }
.revisions, .revisions h1, .revisions small, .inventory summary, .inventory-list a { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.revisions { gap:8px 18px; }
.revisions h1 { margin:0; font:600 16px/1.4 var(--font-sans); }
.revisions small, .inventory-list small, .usage small { color:var(--c-fg-muted); font:12px/1.5 var(--font-sans); }
.revisions small span[title] { font-family:var(--doc-mono); padding:2px 6px; background:var(--c-bg1); border-radius:4px; }
.inventory { display:contents; }
.inventory::details-content { flex-basis:100%; min-width:0; }
.inventory summary { cursor:pointer; list-style:none; font:500 13px/1.6 var(--font-sans); color:var(--c-fg-muted); gap:14px; }
.inventory summary::-webkit-details-marker { display:none; }
.inventory summary:hover, .file-link:hover { color:var(--c-fg); }
.inventory[open] summary svg { transform:rotate(180deg); }
.inventory b { color:var(--state); font:550 13px/1.5 var(--font-sans); }
.inventory-list { flex-basis:100%; padding:6px 0; border:1px solid var(--c-line); border-radius:5px; }
.inventory-list b { min-width:5em; }
.line-counts { margin-inline-start:auto; display:flex; gap:10px; font:12px/1.5 var(--doc-mono); color:var(--c-ok); }
.line-counts span + span { color:var(--c-danger); }
.inventory-list a { gap:12px; text-decoration:none; color:inherit; padding:4px 12px; }
.inventory-list a:hover { background:var(--c-bg1); }
.inventory-list code { background:transparent; padding:0; font-family:var(--font-sans); }
.page-group { margin-bottom:24px; }
.page { position:relative; min-width:0; padding:0 2px 9px; margin-bottom:14px; scroll-margin-top:12px; }
.page::before { content:""; position:absolute; inset:14px 0 0; border:1px solid var(--c-line); border-radius:5px; pointer-events:none; }
.page-group .page { margin-bottom:10px; }
.page-head { position:relative; display:flex; align-items:start; gap:4px 12px; margin:0 10px 4px; }
.frame-label, .frame-actions { display:flex; align-items:center; min-width:0; max-width:100%; min-height:28px; padding-inline:6px; background:var(--c-bg0); }
.frame-label { gap:6px 10px; flex-wrap:wrap; }
.frame-actions { gap:4px; margin-inline-start:auto; flex-shrink:0; }
.path, .path a, .crumb, .file-link { display:inline-flex; align-items:center; gap:6px; min-width:0; max-width:100%; color:inherit; margin:0; text-decoration:none; }
.path { font:600 14px/1.55 var(--font-sans); }
.path:has(.crumb) { font-weight:400; color:var(--c-fg-muted); }
.path svg, .crumb img { flex:none; }
.crumb > span, .path-middle { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.crumb:last-child { flex-shrink:0; max-width:calc(100% - 7.5em); }
.crumb:only-child { max-width:100%; }
.crumb:first-child:not(:last-child) { min-width:38px; }
.path-middle { flex-shrink:10000; min-width:1em; }
.path-middle::before { content:"\\200b"; }
.path-middle > * { vertical-align:middle; }
.path-middle > .crumb { max-width:none; }
.path-middle > svg { margin-inline:6px; }
.empty, .location, .side-details, .caption, .file-link { color:var(--c-fg-muted); }
.source-path { font:12px/1.5 var(--font-sans); color:var(--c-fg-muted); }
.path svg[width="14"] { color:var(--c-fg-faint); }
.doc-icon { width:18px; height:18px; object-fit:contain; }
.location a, article a, .usage a:hover { color:var(--c-accent); }
.files-head, .files-nav h3 { font:600 14px/1.5 var(--font-sans); color:var(--c-fg-muted); }
.files-nav { margin-top:10px; border-top:1px solid var(--c-line); }
.files-nav h3 { padding-inline:16px; margin:12px 0 6px; }
.files-head { margin:20px 0 6px; break-after:avoid; }
.expand, .expand span { display:grid; place-items:center; }
.expand { position:relative; flex:none; color:var(--c-fg-muted); border-radius:4px; cursor:pointer; }
.expand span { width:26px; height:26px; }
.expand:hover, .expand:has(:checked) { background:var(--c-bg1); color:var(--c-fg); }
.expand input:checked + span, .expand input:not(:checked) + span + span { display:none; }
.switch { display:inline-flex; margin-inline-start:auto; padding:2px; border:1px solid var(--c-line); border-radius:5px; background:var(--c-bg1); }
.switch label { padding:3px 9px; font:500 12px/1.5 var(--font-sans); cursor:pointer; border-radius:3px; }
.switch label:has(:checked) { background:var(--c-bg0); color:var(--c-fg); box-shadow:0 0 0 1px var(--c-line); }
.switch label:has(:focus-visible), .expand:has(:focus-visible) { outline:2px solid var(--c-accent); }
.switch input, .expand input { position:absolute; width:1px; height:1px; clip-path:inset(50%); }
.pair, .reference-pair { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); }
@media screen {
  .inventory:not([open])::details-content { display:none; }
  .inventory-list { max-height:40dvh; overflow:auto; }
  .page:not(:has(> .page-head .expand :checked)) [data-context]:not(:target) { display:none; }
  .pair { max-height:72dvh; overflow:auto; }
  .usage-group article { max-height:24rem; overflow:auto; }
  .data-table-scroll { overflow:auto; }
}
.side { min-width:0; padding:6px clamp(10px,1.6vw,20px); }
.side + .side { border-inline-start:1px solid var(--c-line); }
.side-details { display:flex; align-items:center; gap:6px; font-size:12px; }
.side-details:has(+ :not(:empty)) { margin-bottom:10px; }
article { font:14px/1.75 var(--font-sans); }
.all .page { max-width:900px; margin-inline:auto; }
.all .page > :is(article,pre,.views,.location) { margin:8px 20px 12px; }
article img { display:block; max-width:100%; height:auto; }
.file-card .preview img { max-height:15rem; object-fit:contain; margin:auto; }
.file-card.icon .preview img { width:64px; margin:8px; }
article figure { margin:10px 0; }
.preview .codeblk-head { cursor:default; }
article button { display:none; }
article pre, pre.source-lines { white-space:pre-wrap; overflow-wrap:anywhere; }
pre.source-lines { margin:0; background:transparent; padding:0; font:13px/var(--review-line) var(--doc-mono); }
.preview:has([data-line]), pre.source-lines {
  --number-width:calc(var(--digits,2) * 8px);
  position:relative; padding-inline-start:calc(var(--number-width) + 14px);
}
[data-line]::before {
  content:attr(data-line); position:absolute; inset-inline-start:0; width:var(--number-width);
  font:12px/var(--review-line) var(--doc-mono); text-align:end; white-space:nowrap;
  color:var(--c-fg-faint); pointer-events:none; user-select:none;
}
.removed-block, .source-lines span[data-line]:has(> del) { --change:var(--c-danger); }
.removed-block::before, .source-lines [data-line]:has(> del)::before { color:var(--c-danger); }
/* Keep the rule in the number gutter, outside list markers and quote padding. */
.preview h1[id] { border-left:0; padding-left:0; }
.preview :is(ul,ol) { padding-inline-start:2.5em; }
.preview li > .changed-block { --indent:2.5em; }
.preview blockquote > .changed-block { --indent:19px; }
.changed-block, .removed-block, .source-lines mark, .source-lines span[data-line]:has(> del) {
  margin-inline-start:calc(-9px - var(--indent,0px)); padding-inline-start:calc(6px + var(--indent,0px));
  border-inline-start:3px solid color-mix(in srgb,var(--change) 82%,var(--c-line));
}
.preview:not(:has([data-line])) > .changed-block { margin-inline-start:0; }
tr[data-changed] > :first-child, .data-table tr:has(.edit) > :first-child {
  box-shadow:inset 3px 0 color-mix(in srgb,var(--change) 82%,var(--c-line));
}
.preview tr[data-line]::before { margin-top:4px; }
.preview table { max-width:100%; }
.preview .codeblk > pre.source-lines { padding-block:10px 5px; }
.preview p, .removed-block { line-height:var(--review-line); }
.pair .preview p { margin:0; }
.removed-block { white-space:pre-wrap; }
/* Text views share a single track sized by the taller view. Media and locations resize. */
@media screen {
  .views { display:grid; grid-template-columns:minmax(0,1fr); }
  .views > div { grid-area:1/1; min-width:0; }
  .views:has(img:not(.doc-icon)) { display:block; }
  .views:has(img:not(.doc-icon)) > div { display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:1fr; }
  .views:has(img:not(.doc-icon)) > div > * { min-height:0; overflow:clip; }
  .page:has(> .page-head input[value=native]:checked) .reader-view,
  .page:not(:has(> .page-head input[value=native]:checked)) .editor-view,
  .versions:has(> .switch input[value=old]:checked) > .views > .current-version,
  .versions:has(> .switch input[value=current]:checked) > .views > .prior-version {
    visibility:hidden; opacity:0; grid-template-rows:0fr;
  }
}
@media screen and (prefers-reduced-motion:no-preference) {
  .views:has(img:not(.doc-icon)) > div { transition:grid-template-rows .22s ease, opacity .16s ease; }
}
.reference-pair > div { min-width:0; padding:2px clamp(10px,1.6vw,20px) 5px; }
.reference-pair > .after { border-inline-start:1px solid var(--c-line); }
.references > :is(label,span) { display:inline-flex; align-items:center; gap:5px; padding-block:2px; font:12px/1.5 var(--font-sans); color:var(--c-fg-faint); }
.references > label { cursor:pointer; color:var(--c-fg-muted); }
.references > label:hover { color:var(--c-fg); }
.references b { font-weight:550; color:var(--change); font-variant-numeric:tabular-nums; }
.page:has(.expand :checked) .references > label svg { transform:rotate(180deg); }
.locations { margin-top:5px; padding-block:6px; border-top:1px solid var(--c-line-soft); }
.versions > .switch { display:flex; width:fit-content; margin-bottom:8px; }
.placement { margin:12px 0; }
.placement .file-link { float:left; font:13px/2 var(--font-sans); }
.versions > .switch label { display:flex; align-items:center; padding:4px 8px; color:var(--c-fg-muted); }
.versions > .switch label:has(:checked) { color:var(--c-ok); }
.versions > .switch label:has([value=old]:checked) { color:var(--c-danger); }
.placement > :not(.versions), .placement .versions > :not(.switch) { clear:both; }
.usage { display:flex; align-items:center; flex-wrap:wrap; gap:4px 12px; padding:5px 0; }
.usage small { margin-inline-start:auto; }
.usage-group + .usage-group { margin-top:12px; border-top:1px solid var(--c-line-soft); padding-top:10px; }
.usage .path { font-size:14px; }
.usage .caption { font-size:13px; }
.usage-group article { margin-top:6px; }
.data-table-scroll { font-size:14px; }
.data-table-resize { display:none; }
.data-table table { width:100%; }
.data-table th, .data-table td { text-align:start; white-space:pre; }
.data-table th { color:var(--c-fg-muted); font-weight:500; }
.before, .prior-version { --change:var(--c-danger); }
.after, .current-version { --change:var(--c-ok); }
.page { --change:var(--state,var(--c-accent)); }
.source-lines :is(span, mark):not(.edit) { display:block; min-height:1lh; }
del { --change:var(--c-danger); text-decoration:line-through; }
.source-lines mark { color:inherit; background:none; }
/* An opaque tint keeps adjacent runs and wrapped lines the same color. */
.edit { font-weight:inherit; background:color-mix(in srgb,var(--change) 24%,var(--c-bg0)); }
@media screen { .edit { padding-block:2px; } }
.preview li p { margin-block:0; }
.all .page { display:none; }
.all .page:is(:target,:has(:target)), .all main:not(:has(:target)) > .initial { display:block; }
@media screen and (max-width:640px) {
  body.all { display:flex; flex-direction:column; height:100dvh; }
  .all main { flex:1; min-height:0; }
  #sidebar { position:static; height:auto; max-height:35dvh; border:0; border-bottom:1px solid var(--c-line); }
  .page-head { margin-inline:4px; column-gap:2px; }
  .frame-label, .frame-actions { padding-inline:4px; }
  .page-head:has(.switch) { flex-wrap:wrap; }
  .path, .path a, .crumb { gap:4px; }
  .locations { padding-inline:12px; }
  .all .page > :is(article,pre,.views,.location) { margin-inline:12px; }
  .inventory summary { font-size:12px; gap:6px 8px; }
  .inventory summary b { font-size:inherit; }
  .page:has(.expand :checked) .reference-pair { grid-template-columns:minmax(0,1fr); }
  .reference-pair > .after { border:0; }
  .side { padding-inline:12px; }
  .pair { grid-template-columns:minmax(0,1fr); }
  .side:empty { display:none; }
  .side + .side { border-inline-start:0; }
  .side:not(:empty) + .side { border-block-start:1px solid var(--c-line); }

}
@page { size:A4; margin:12mm; }
@media print {
  :root { --review-line:20px; }
  body.all { display:block; } #sidebar,.inventory summary svg { display:none; }
  .inventory::details-content { content-visibility:visible; }
  .inventory-list a { padding-block:1px; font-size:12px; break-inside:avoid; }
  main { padding:0; } .all .page { display:block; } .page-head,.side-details { break-after:avoid; }
  .page { break-inside:avoid; }
  .path,.path a { flex-wrap:wrap; }
  .path-middle { display:contents; }
  .path-middle::before { content:none; }
  .path-middle > svg { margin:0; }
  .crumb:last-child,.path-middle > .crumb { max-width:100%; }
  .crumb > span { white-space:normal; overflow:visible; }
  .editor-view,.prior-version { display:none; }
  article pre { overflow:visible; }
  .data-table th, .data-table td { white-space:pre-wrap; }
  .expand,.switch,.versions > .switch,.frame-actions,.references > label svg { display:none; }
  * { print-color-adjust:exact; }
}
`;
