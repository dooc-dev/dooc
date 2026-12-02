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
:root { ${LIGHT_C} ${DOC_FROM_C} --font-sans:"IBM Plex Sans JP",-apple-system,"Segoe UI",sans-serif; --doc-mono:ui-monospace,monospace; }
@media(prefers-color-scheme:dark) { :root:not([data-theme=light]) { ${DARK_C} } }
:root[data-theme=dark] { ${DARK_C} }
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
body.only main { max-width:90rem; margin:auto; }
:focus-visible { outline:2px solid var(--c-accent); outline-offset:-2px; }
#sidebar { position:sticky; top:0; height:100dvh; overflow:auto; border-inline-end:1px solid var(--c-line); background:var(--c-bg1); }
#sidebar-head { border-bottom:1px solid var(--c-line); }
#sidebar-head a { font-weight:600; }
#nav-groups { padding-block:8px; }
#nav-groups .nav-item { display:block; }
#sidebar .nav-row { padding-right:6px; }
#sidebar summary { list-style:none; cursor:pointer; }
#sidebar summary::-webkit-details-marker { display:none; }
#sidebar details[open] > summary .nav-tree-toggle { transform:rotate(90deg); }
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
.report-tools { display:flex; align-items:center; gap:8px; margin-bottom:14px; }
.report-tools::before,.report-tools::after { content:""; border-block-start:1px solid var(--c-line); }
.report-tools::before { flex:1; } .report-tools::after { width:8px; }
.page { margin:0 0 26px; scroll-margin-top:8px; }
.page-head { display:flex; align-items:center; flex-wrap:wrap; gap:4px 12px; padding:6px 0 10px; }
.page-head h2 { margin:0; font:550 20px/1.4 var(--font-sans); }
.path, .empty, .location, .side-head { color:var(--c-fg-muted); }
.path { margin:0; font-size:12px; }
.location a, article a { color:var(--c-accent); }
.switch { display:inline-flex; margin-inline-start:auto; padding:2px; border:1px solid var(--c-line); border-radius:5px; background:var(--c-bg1); }
.switch label { padding:3px 9px; font:500 12px/1.5 var(--font-sans); cursor:pointer; border-radius:3px; }
.switch label:has(:checked) { background:var(--c-bg0); color:var(--c-fg); box-shadow:0 0 0 1px var(--c-line); }
.switch label:focus-within { outline:2px solid var(--c-accent); }
.switch input { position:absolute; width:1px; height:1px; clip-path:inset(50%); }
.pair { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); border-block:1px solid var(--c-line); }
.side { min-width:0; padding:0 clamp(8px,1.7vw,22px) 14px; }
.side + .side { border-inline-start:1px solid var(--c-line); }
.side-head { padding:8px 0; font:500 12px/1.5 var(--font-sans); border-bottom:1px solid var(--c-line-soft); margin-bottom:12px; }
.side-head img { width:18px; height:18px; vertical-align:middle; margin-inline-start:6px; }
.side-head small { margin-inline-start:6px; font:12px var(--doc-mono); }
article { font:15px/1.65 var(--reader-font,system-ui,sans-serif); }
.all .page { max-width:860px; margin-inline:auto; }
article img { display:block; max-width:100%; height:auto; }
article figure { margin:10px 0; }
.preview .codeblk-head { cursor:default; }
article button { display:none; }
article pre, pre.native { white-space:pre-wrap; overflow-wrap:anywhere; }
pre.native { margin:0; background:transparent; padding:0; font:13px/1.6 var(--doc-mono); }
.page .native { display:none; }
body:has(.switch input[value=native]:checked) .preview { display:none; }
body:has(.switch input[value=native]:checked) .native { display:block; }
.before { --change:var(--c-danger); }
.after { --change:var(--c-ok); }
.page { --change:var(--state,var(--c-accent)); }
.removed-block, .source-lines del { --change:var(--c-danger); }
.source-lines :is(span, mark, del) { display:block; min-height:1lh; }
.source-lines del { text-decoration:line-through; }
.changed-block,.removed-block { display:flow-root; }
.changed-block,.removed-block,.source-lines mark,.source-lines del { position:relative; color:inherit; background:color-mix(in srgb,var(--change) 11%,transparent); }
:is(.changed-block,.removed-block,.source-lines mark,.source-lines del)::before { content:""; position:absolute; inset-block:0; inset-inline-end:100%; width:3px; background:var(--change); pointer-events:none; }
.source-lines { padding-inline-start:4px; }
.preview .changed-row > :is(th,td) { background:color-mix(in srgb,var(--change) 11%,transparent); }
.preview .changed-row > :first-child { box-shadow:inset 3px 0 var(--change); }
.preview li p { margin-block:0; }
.all .page { display:none; }
.all .page:is(:target,:has(:target)), .all main:not(:has(:target)) > .initial { display:block; }
@media(max-width:640px) {
  body.all { display:block; }
  #sidebar { position:static; height:auto; max-height:35dvh; border:0; border-bottom:1px solid var(--c-line); }
  .page-head h2 { font-size:18px; }
  .side-head small { display:block; margin:0; }
}
@page { size:A4; margin:12mm; }
@media print {
  body.all { display:block; } #sidebar,.report-tools { display:none; }
  main { padding:0; } .all .page { display:block; } .page-head,.side-head { break-after:avoid; }
  .page { margin-bottom:14px; } body { color:#111; background:#fff; }
  * { print-color-adjust:exact; }
}
`;
