export const GIT_CSS = `
#panel:has(.branch-conflicts:not([hidden])) :is(#cm, #save, #status, #split-preview) { display: none; }
.branch-conflicts:not([hidden]) { display: flex; flex-direction: column; min-height: 0; color: var(--c-fg); background: var(--c-bg1); font: 12px/1.5 var(--font-sans); }
.branch-conflicts { flex: 1; }
.branch-conflicts [hidden], .merge-comparison [hidden] { display: none !important; }
#phead:has(.merge-comparison:not([hidden])) { grid-template-columns: minmax(90px, 1fr) clamp(190px, calc(100% - 304px), 480px) minmax(max-content, 1fr); }
#panel:has(.branch-conflicts:not([hidden])) #phead {
    grid-template-columns: 90px minmax(0, 1fr) 90px;
}
#editor-header-workspace:has(.merge-comparison:not([hidden])) { grid-column: 2; justify-content: center; --merge-button-width: 22px; }
#editor-header-workspace:has(.merge-comparison:not([hidden])) .workspace-select { flex: 0 1 auto; max-width: 65%; }
.merge-comparison .pbtn { width: var(--merge-button-width); height: 22px; color: var(--c-fg-muted); background: transparent; }
.merge-comparison .pbtn:enabled:is(:hover,:focus-visible) { color: var(--c-fg); background: transparent; }
.merge-comparison .pbtn:focus-visible, .merge-diff:focus-visible { outline: 1px solid currentColor; }
.merge-pager > .pbtn svg { width: 15px; height: 15px; }
.merge-pager > .pbtn:disabled { color: var(--c-fg-faint); opacity: .5; cursor: default; }
.merge-diff { flex: none; display: inline-flex; gap: 4px; align-items: center; height: 22px; padding: 0 7px 0 1px; border: 0; background: transparent; color: var(--c-fg-muted); font: 500 11px var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; }
.merge-diff .added { color: var(--c-ok); }
.merge-diff .removed { color: var(--c-danger); }
.merge-diff:hover span { text-decoration: underline; text-underline-offset: 3px; }
.merge-tools, .merge-pager, .merge-position { display: inline-flex; align-items: center; flex: none; }
.merge-tools { position: relative; gap: 3px; }
.merge-diff:not([hidden]) + .merge-tools::before { content: ""; position: absolute; left: -6px; top: 50%; height: 11px; transform: translateY(-50%); border-left: 1px solid var(--c-line); }
.app-dialog:has(.branch-diff-preview) { width: min(880px, calc(100vw - 32px)); }
.branch-diff-preview { font: 12px var(--font-sans); color: var(--c-fg-muted); }
.branch-diff-preview .git-diff { max-height: 60vh; }
.merge-comparison:not([hidden]) { display: contents; }
.merge-comparison .git-icon { display: flex; }
.merge-comparison > .git-icon { color: var(--c-fg-muted); }
.merge-comparison .language-select { flex: 0 1 auto; min-width: 0; max-width: 65%; }
.merge-comparison .language-select-input {
    field-sizing: content; width: auto; max-width: 100%; padding-inline: 4px 18px; background: transparent; border: none; text-overflow: ellipsis; font: 12px var(--font-sans); cursor: pointer;
}
.merge-comparison .language-select::after { right: 5px; }
#editor-header-workspace:has(.merge-comparison:not([hidden])) .workspace-picker-input { field-sizing: content; width: auto; max-width: 100%; text-align: right; }
.merge-comparison > .language-select .language-select-input { color: var(--c-accent); }
.merge-count { color: var(--c-ok); font: 600 12px var(--font-sans); }
.merge-position { position: relative; color: var(--c-fg-muted); font: 500 12px var(--font-sans); font-variant-numeric: tabular-nums; white-space: nowrap; cursor: text; }
.merge-position .language-select { display: contents; }
.merge-position .language-select::after { display: none; }
.merge-position .language-select-input { field-sizing: fixed; box-sizing: border-box; width: calc(2 * var(--page-width) + .5em); padding: 0 calc(var(--page-width) + .5em) 0 0; text-align: right; font: inherit; font-variant-numeric: tabular-nums; color: var(--c-fg); cursor: text; height: 22px; }
.merge-position > span { position: absolute; right: 0; pointer-events: none; }
.merge-position .language-select-input[aria-disabled=true] { color: var(--c-fg-muted); cursor: default; }
.merge-position:focus-within { box-shadow: inset 0 -1px var(--c-accent); }
.merge-position .language-options { max-height: calc(10 * 28px); overscroll-behavior: contain; }
.merge-position .language-options button { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 28px; font-variant-numeric: tabular-nums; }
.merge-position .language-options button span { color: var(--c-fg-muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; direction: rtl; text-align: right; unicode-bidi: plaintext; }
.merge-comparison .merge-filter.active { color: var(--c-accent); }
.merge-filter svg { width: 17px; height: 17px; stroke-width: 1.8; }
.merge-filter-menu { position: fixed; inset: auto; margin: 0; box-sizing: border-box; width: min(160px, 95vw); padding: 4px; color: var(--c-fg); background: var(--c-bg1); border: 1px solid var(--c-line); border-radius: 6px; box-shadow: 0 4px 14px var(--c-shadow); font: 12px var(--font-sans); }
.merge-filter-menu label { display: flex; align-items: center; gap: 8px; padding: 0 8px; height: 30px; cursor: pointer; border-radius: 4px; }
.merge-filter-menu label:hover { background: var(--c-bg2); }
.merge-filter-menu label span[aria-hidden] { margin-inline-start: auto; color: var(--c-fg-muted); font-variant-numeric: tabular-nums; }
.merge-file-diff { flex: 1; overflow: auto; }
.merge-file-heading { padding: 6px 10px; color: var(--c-fg-muted); overflow-wrap: anywhere; border-bottom: 1px solid var(--c-line); }
.merge-file-patch .git-diff { margin: 0; padding-block: 6px; background: var(--c-bg0); color: var(--c-fg); font: 12px/1.6 var(--doc-mono); white-space: pre; tab-size: 4; }
.merge-file-patch .git-hint { padding-inline: 10px; color: var(--c-fg-muted); }
.merge-choices { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 5px 4px; }
.merge-choices > button {
    --merge-color: var(--c-fg-faint);
    box-sizing: border-box; min-height: 28px; border-radius: 5px; cursor: pointer;
    color: var(--c-fg); background: color-mix(in srgb,var(--merge-color) 11%,var(--c-bg0));
    border: 1px solid color-mix(in srgb,var(--merge-color) 42%,var(--c-line));
    box-shadow: 0 1px 2px var(--c-shadow);
}
.merge-choices button {
    display: inline-flex; align-items: center; max-width: 100%; height: 28px; padding: 0 9px; font: 500 12px/1.4 var(--font-sans);
}
.merge-choices > button:enabled:hover {
    background: color-mix(in srgb,var(--merge-color) 22%,var(--c-bg0)); border-color: var(--merge-color);
}
.merge-choices > button:enabled:active { box-shadow: inset 0 1px 3px var(--c-shadow); }
.branch-conflicts :is(button,select):focus-visible { outline: 2px solid var(--c-accent); outline-offset: 1px; }
.merge-unsupported { padding: 8px 12px; overflow-wrap: anywhere; color: var(--c-danger); }
.merge-count > .pbtn { color: inherit; font: inherit; font-size: 15px; }
.merge-comparison .language-options button[data-value=""] { color: var(--c-danger); border-bottom: 1px solid var(--c-line); }
.merge-editor { flex: 1; min-height: 0; overflow: hidden; background: var(--doc-bg); }
.merge-editor .cm-editor { height: 100%; }
.merge-editor .cm-scroller { overflow: auto; }
.merge-editor .cm-line.merge-current, .merge-choices button:first-child { --merge-color: var(--c-ok); }
.merge-editor .cm-line.merge-incoming, .merge-choices button:nth-child(2) { --merge-color: var(--c-accent); }
.merge-editor .cm-line:is(.merge-current,.merge-incoming) { background: color-mix(in srgb,var(--merge-color) 10%,transparent); box-shadow: inset 2px 0 var(--merge-color); }
.merge-editor .cm-line.merge-marker { background: color-mix(in srgb,var(--merge-color) 21%,transparent); font-size: .85em; }
.merge-choices button:has(.merge-branch) { display: inline-grid; grid-template-columns: minmax(0, 1fr); align-content: center; padding-block: 1px; text-align: center; }
.merge-choices .merge-branch { font-size: 10.5px; line-height: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.merge-choices .merge-branch::before { content: ""; display: inline-block; width: 7px; height: 7px; margin-inline-end: 5px; border-radius: 50%; background: var(--merge-color); }
.merge-choices time { color: var(--c-fg-muted); font-size: 9.5px; line-height: 11px; font-weight: 400; font-variant-numeric: tabular-nums; white-space: nowrap; }
@container editor-panel (max-width: 600px) {
    #editor-header-workspace:has(.merge-comparison:not([hidden])) { gap: 2px; --merge-button-width: 20px; }
    .merge-comparison > .language-select .language-select-input { padding-inline: 2px; }
    .merge-comparison .language-select::after { display: none; }
}
@container editor-panel (max-width: 510px) {
    #phead:has(.merge-comparison:not([hidden])) { grid-template-columns: 36px minmax(0, 1fr) auto; }
    #phead:has(.merge-comparison:not([hidden])) #editor-llm { display: none; }
}
@container editor-panel (max-width: 410px) {
    #panel #phead:has(.merge-comparison:not([hidden])) { grid-template-columns: 26px minmax(0, 1fr) auto; gap: 1px; padding-inline: 2px; }
    #editor-header-workspace:has(.merge-comparison:not([hidden])) { gap: 1px; --merge-button-width: 17px; }
    .merge-tools { gap: 1px; }
    .merge-diff { flex-direction: column; justify-content: center; line-height: 10px; }
    .merge-comparison > .language-select .language-select-input { padding-inline: 0; }
    #editor-header-workspace:has(.merge-comparison:not([hidden])) .workspace-select { max-width: 40%; }
    #editor-header-workspace:has(.merge-comparison:not([hidden])) .workspace-picker-input { padding-inline: 0; }
    .merge-comparison > .git-icon svg { width: 12px; }
    .merge-diff { gap: 2px; font-size: 10px; padding-inline-end: 5px; }
    .merge-diff:not([hidden]) + .merge-tools::before { left: -3px; }
    .merge-position, .merge-count { font-size: 11px; }
}
@container editor-panel (max-width: 395px) {
    .merge-choices { gap: 4px; }
    .merge-choices button { padding-inline: 5px; font-size: 11px; }
}
body.edit:has(#preview-panes:not(.split) .preview-pane.active .git-page) #panel { display: none; }
.preview-pane.resources-pane:has(.git-page) { background: var(--c-bg0); }
.git-page { container: git-console / inline-size; width: 100%; min-width: 0; color: var(--c-fg); font: 14px/1.5 var(--font-sans); }
.git-page > #git-manager { max-width: 1100px; min-width: 0; margin: 0 auto; padding: 28px 0; }
.git-page [hidden] { display: none !important; }
.git-page details > summary { opacity: 1; }
.git-controls { min-width: 0; margin: 0; padding: 0; border: 0; }
.git-header, .git-identity, .git-toolbar, .git-branches, .git-section-head, .git-section-title, .git-actions, .git-checkbox { display: flex; align-items: center; gap: 8px; }
.git-header, .git-section-head { flex-wrap: wrap; justify-content: space-between; gap: 12px 18px; }
.git-header { justify-content: flex-start; }
.git-header .git-toolbar { margin-inline-start: auto; }
.git-page :is(h1,h2,h3,p,pre) { margin: 0; }
.git-page h1, .git-page h2, .git-page h3 { padding: 0; border: 0; color: var(--c-fg); font-family: var(--font-sans); }
.git-identity { min-width: 0; gap: 10px; }
.git-header h1 { margin: 0; overflow-wrap: anywhere; font-size: 24px; line-height: 1.2; font-weight: 650; letter-spacing: -.025em; }
.git-page h2 { font-size: 16px; font-weight: 600; line-height: 1.4; }
.git-icon { display: inline-flex; flex: none; align-items: center; justify-content: center; }
.git-identity > .git-icon { width: 34px; height: 34px; border-radius: 7px; background: var(--c-bg1); color: var(--c-fg-muted); }
.git-identity > .git-icon svg { width: 22px; height: 22px; }
.git-toolbar, .git-actions { flex-wrap: wrap; gap: 6px; }
.app-dialog[open]:has(.git-report-preview) { display: block; box-sizing: border-box; width: min(84rem,calc(100vw - 24px)); max-height: 98dvh; padding: 16px 1px 1px; border: 0; background: transparent; box-shadow: none; }
.app-dialog:has(.git-report-preview) > :is(h2,.dialog-actions) { display: none; }
.git-report-preview { position: relative; border: 1px solid var(--c-line); border-radius: 9px; padding: 20px 0 0; background: var(--c-bg0); }
.git-report-preview iframe { display: block; width: 100%; height: min(84dvh,64rem); border: 0; border-radius: 0 0 9px 9px; background: var(--c-bg0); }
.git-report-branch,.git-report-actions { position: absolute; top: 0; transform: translateY(-50%); display: flex; align-items: center; background: var(--c-bg0); color: var(--c-fg-muted); }
.git-report-branch { inset-inline-start: 14px; max-width: calc(100% - 108px); gap: 7px; padding-inline: 6px; font: 500 13px/22px var(--font-sans); }
.git-report-branch > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.git-report-actions { inset-inline-end: 12px; padding-inline: 3px; }
.git-report-actions :is(a,button) { display: grid; place-items: center; width: 30px; height: 28px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: inherit; cursor: pointer; }
.git-report-actions :is(a,button):is(:hover,:focus-visible) { background: var(--c-raised); color: var(--c-fg); }
.git-page .git-button, .git-new-branch > summary { display: inline-flex; box-sizing: border-box; align-items: center; justify-content: center; gap: 5px;
  min-height: 32px; padding: 4px 10px; border: 1px solid var(--c-line); border-radius: 5px; color: var(--c-fg); background: var(--c-bg0); font: 500 12px/1.4 var(--font-sans); cursor: pointer; }
.git-page .git-button:not(:disabled):hover, .git-new-branch > summary:hover { background: var(--c-raised); }
.git-page .git-button:disabled { color: var(--c-fg-muted); background: var(--c-bg1); opacity: .65; cursor: default; }
.git-page :is(button,summary,a,input,textarea,select,pre):focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
.git-page :is(input:not([type=checkbox]),textarea,select) { box-sizing: border-box; min-width: 0; max-width: 100%; margin: 0; border: 1px solid var(--c-line);
  border-radius: 5px; padding: 6px 9px; background: var(--c-bg0); color: var(--c-fg); font: 13px/1.5 var(--font-sans); }
.git-page :is(input,textarea)::placeholder { color: var(--c-fg-faint); opacity: 1; }
.git-page select option { background: var(--c-bg0); color: var(--c-fg); }
.git-branches { flex-wrap: wrap; gap: 6px 12px; min-width: 0; }
.git-branch-select { display: inline-flex; align-items: center; gap: 3px; min-width: 0; max-width: 100%; color: var(--c-fg-muted); }
.git-branch-select select { width: auto; max-width: min(48ch,100% - 22px); border-color: transparent; padding: 4px 2px; color: var(--c-fg); font: 13px var(--doc-mono); text-overflow: ellipsis; }
.git-revision { border-inline-start: 1px solid var(--c-line); padding-inline-start: 12px; color: var(--c-fg-muted); font: 12px var(--doc-mono); }
.git-new-branch { min-width: 0; max-width: 100%; }
.git-new-branch > summary { border-color: transparent; background: none; color: var(--c-fg-muted); list-style: none; }
.git-new-branch > summary::before { content: "+"; font: 16px var(--doc-mono); }
.git-new-branch[open] { flex-basis: 100%; }
.git-new-branch[open] > summary::before { content: "−"; }
.git-new-branch > summary::-webkit-details-marker { display: none; }
.git-new-branch form { margin: 6px 0 4px; }
.git-tabs { display: flex; flex-wrap: wrap; gap: 18px; margin: 19px 0 22px; border-bottom: 1px solid var(--c-line); }
.git-tabs a { display: inline-flex; align-items: center; gap: 7px; min-height: 36px; padding-inline: 2px; border-bottom: 2px solid transparent; color: var(--c-fg-muted); text-decoration: none; font-size: 13px; }
.git-tabs a:hover { color: var(--c-fg); }
.git-tabs a[aria-current] { border-color: var(--c-accent); color: var(--c-fg); font-weight: 600; }
.git-pr-filters { align-self: center; justify-content: flex-end; max-width: 100%; margin: 0 0 4px auto; }
.git-pr-filters .git-button { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
.git-page .git-commit-jump { display: none; }
.git-count { display: inline-block; min-width: 1.6em; padding: 1px 5px; border-radius: 4px; background: var(--c-raised); color: var(--c-fg-muted); font: 500 11px/1.5 var(--font-sans); font-variant-numeric: tabular-nums; text-align: center; }
.git-workspace { display: grid; align-items: start; grid-template-columns: minmax(0,1fr) minmax(240px,30%); gap: 32px; }
.git-content, .git-side, .git-files, .git-group { min-width: 0; }
.git-side { display: grid; align-content: start; gap: 20px; }
.git-section-head { margin-bottom: 14px; }
.git-search { display: flex; align-items: center; align-self: center; gap: 6px; min-width: 0; width: min(190px,100%); margin: 0 0 4px auto; box-sizing: border-box; padding-inline: 8px; border: 1px solid var(--c-line); border-radius: 5px; color: var(--c-fg-muted); }
.git-search input[type=search] { width: 100%; min-height: 30px; padding: 4px 0; border: 0; background: transparent; }
.git-search:focus-within { outline: 2px solid var(--c-accent); outline-offset: 1px; }
.git-search input:focus-visible { outline: none; }
.git-groups { display: grid; gap: 16px; }
.git-group { border: 1px solid var(--c-line); border-radius: 6px; }
.git-page .git-group-title { display: flex; align-items: center; gap: 8px; min-height: 36px; padding-inline: 12px; border-radius: 5px 5px 0 0; background: var(--c-bg1); font: 600 13px var(--font-sans); }
.git-file { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 0 8px; border-top: 1px solid var(--c-line-soft); }
.git-file:has(.git-file-open[aria-expanded=true]) { background: var(--c-bg1); }
.git-file-open { display: grid; grid-template-columns: 6px minmax(0,1fr) auto; align-items: center; gap: 10px; min-width: 0; min-height: 40px; padding: 6px 0 6px 12px;
  border: 0; border-radius: 3px; background: none; color: var(--c-fg); text-align: start; cursor: pointer; }
.git-file-open:hover .git-filename { text-decoration: underline; text-underline-offset: 3px; }
.git-file-open::before, .git-pr-open::before, .git-review-file > summary::before { content: ""; width: 5px; height: 5px; border-right: 1.5px solid var(--c-fg-muted); border-bottom: 1.5px solid var(--c-fg-muted); transform: rotate(-45deg); }
.git-file-open[aria-expanded=true]::before, .git-pr-open[aria-expanded=true]::before, .git-review-file[open] > summary::before { transform: rotate(45deg); }
.git-file-path { display: flex; flex-wrap: wrap; align-items: baseline; gap: 1px 9px; min-width: 0; overflow-wrap: anywhere; }
.git-filename { font: 500 13px/1.4 var(--doc-mono); }
.git-directory, .git-upstream { color: var(--c-fg-muted); font: 12px/1.4 var(--doc-mono); }
.git-file-status { color: var(--c-fg-muted); font: 500 12px/1.4 var(--font-sans); }
.git-file-status:is([data-status=A],[data-status="?"]) { color: var(--c-ok); }
.git-file-status:is([data-status=M],[data-status=T]) { color: var(--c-warn); }
.git-file-status:is([data-status=D],[data-status=U]) { color: var(--c-danger); }
.git-file > .git-button { margin-inline-end: 8px; border-color: transparent; background: transparent; }
.git-file > .git-button:has(> .git-icon:only-child) { min-width: 32px; padding-inline: 0; }
.git-file > .git-button svg { width: 15px; height: 15px; }
.git-patch { grid-column: 1/-1; min-width: 0; padding: 0 8px 8px; }
:is(.git-page, .branch-diff-preview) .git-diff { max-height: 320px; overflow: auto; padding: 8px 0; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg0); color: var(--c-fg); font: 12px/1.6 var(--doc-mono); white-space: pre; tab-size: 4; }
.git-line { display: block; width: max-content; min-width: 100%; box-sizing: border-box; padding: 0 8px; }
.git-line.meta { color: var(--c-fg-muted); }
.git-line.hunk { background: color-mix(in srgb,var(--c-info) 10%,var(--c-bg0)); color: var(--c-info); }
.git-line.add { background: color-mix(in srgb,var(--c-ok) 13%,var(--c-bg0)); }
.git-line.del { background: color-mix(in srgb,var(--c-danger) 12%,var(--c-bg0)); }
.git-more { margin: 8px 12px; }
.git-page .git-clean { padding: 24px 16px; border-block: 1px solid var(--c-line); color: var(--c-ok); font-weight: 550; }
.git-page .git-hint, .git-page .git-tracking { margin: 0; color: var(--c-fg-muted); font: 12px/1.5 var(--font-sans); overflow-wrap: anywhere; }
.git-form { display: grid; gap: 10px; }
.git-commit { gap: 7px; }
.git-commit-actions { align-items: flex-start; gap: 4px; }
.git-commit-options > summary { display: grid; place-items: center; width: 32px; min-height: 36px; box-sizing: border-box; list-style: none; border: 1px solid var(--c-line); border-radius: 5px; color: var(--c-fg-muted); cursor: pointer; }
.git-commit-options > summary::-webkit-details-marker { display: none; }
.git-commit-options > summary::after { content: ""; width: 6px; height: 6px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.git-commit-options[open] > summary::after { transform: rotate(225deg); }
.git-commit-options > button { margin-top: 4px; }
.git-section-title > .git-icon { color: var(--c-fg-muted); }
.git-provider { color: var(--c-fg-muted); font-size: 12px; font-weight: 400; overflow-wrap: anywhere; }
.git-staged-total { margin: 9px 0 0 auto; color: var(--c-fg-muted); font: 500 12px var(--font-sans); font-variant-numeric: tabular-nums; }
.git-field { display: grid; gap: 5px; min-width: 0; color: var(--c-fg-muted); font: 500 12px/1.5 var(--font-sans); }
.git-field textarea { width: 100%; resize: vertical; }
.git-commit textarea { width: 100%; min-height: 60px; resize: vertical; }
.git-page .git-primary { min-height: 36px; }
.git-page .git-primary:not(:disabled) { color: var(--doc-accent-fg); border-color: transparent; background: color-mix(in srgb,var(--c-accent) 85%,black); }
.git-page .git-primary:not(:disabled):hover { background: color-mix(in srgb,var(--c-accent) 75%,black); }
.git-page .git-primary:disabled { background: var(--c-raised); opacity: 1; }
.git-sync, .git-stash { display: grid; justify-items: start; gap: 8px; padding: 0 1px; }
.git-stash .git-button { border-color: transparent; color: var(--c-fg-muted); }
.git-page .git-upstream { display: block; max-width: 100%; padding: 0; background: none; overflow-wrap: anywhere; }
.git-prs { display: grid; gap: 0; }
.git-prs > .git-button { justify-self: start; margin-top: 8px; }
.git-pr-create { margin-bottom: 18px; padding: 14px; border: 1px solid var(--c-line); border-radius: 6px; background: var(--c-bg1); }
.git-pr-create h3 { font-size: 15px; }
.git-pr-row { display: grid; grid-template: "title link" auto "meta meta" auto "body body" auto / minmax(0,1fr) auto; align-items: start; column-gap: 16px; min-width: 0; border-top: 1px solid var(--c-line); }
.git-pr-open { grid-area: title; display: grid; grid-template-columns: 6px auto minmax(0,1fr) auto; align-items: baseline; gap: 2px 8px; min-width: 0; padding: 10px 2px 2px; border: 0; color: inherit; background: none; font: inherit; text-align: start; cursor: pointer; }
.git-pr-open::before { align-self: start; margin-top: 7px; }
.git-pr-open:hover .git-pr-title { text-decoration: underline; text-underline-offset: 3px; }
.git-pr-number, .git-pr-route { font: 12px/1.5 var(--doc-mono); color: var(--c-fg-muted); overflow-wrap: anywhere; }
.git-pr-title { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.git-pr-state { font-size: 12px; color: var(--c-fg-muted); }
.git-pr-state[data-state=open] { color: var(--c-ok); }
.git-pr-state[data-state=merged] { color: var(--c-info); }
.git-pr-meta { grid-area: meta; display: flex; align-items: baseline; flex-wrap: wrap; gap: 3px 14px; min-width: 0; padding: 2px 0 10px 16px; }
.git-pr-head { min-width: 0; color: var(--c-fg-muted); font: 12px/1.5 var(--doc-mono); }
.git-pr-head > summary { cursor: pointer; }
.git-pr-head .git-full-sha { display: block; margin: 4px 0; color: var(--c-fg); overflow-wrap: anywhere; user-select: all; }
.git-pr-checks { font-size: 12px; color: var(--c-fg-muted); overflow-wrap: anywhere; }
.git-pr-body { grid-area: body; display: grid; grid-template-columns: minmax(0,1fr); gap: 12px; padding: 2px 0 14px; }
.git-description { max-height: 18em; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.git-pr-body summary { min-height: 30px; color: var(--c-fg); font-size: 13px; font-weight: 500; cursor: pointer; }
.git-pr-files, .git-pr-review, .git-pr-edit { min-width: 0; padding-block: 4px; border-top: 1px solid var(--c-line-soft); }
.git-review-files { min-width: 0; }
.git-review-file > summary { display: flex; align-items: center; gap: 8px; padding: 5px 8px; background: var(--c-bg1); }
.git-review-file > summary::before { flex: none; }
.git-review-file .git-filename { flex: 1; overflow-wrap: anywhere; }
.git-added { color: color-mix(in srgb,var(--c-ok) 85%,var(--c-fg)); }
.git-deleted { color: color-mix(in srgb,var(--c-danger) 85%,var(--c-fg)); }
.git-merge { border-top: 1px solid var(--c-line-soft); padding-top: 10px; }
.git-review-link { grid-area: link; display: inline-flex; align-items: center; justify-self: start; padding: 10px 0 2px; color: var(--c-info); font-size: 13px; text-underline-offset: 3px; overflow-wrap: anywhere; }
.git-prs .git-checkbox { color: var(--c-fg-muted); font-size: 13px; }
.git-feedback { position: sticky; top: 4px; z-index: 2; display: flex; align-items: center; gap: 8px; margin-bottom: 12px; padding: 8px 10px; border: 1px solid var(--c-line); border-radius: 5px; background: var(--c-bg1); }
.git-notice, .git-error { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; }
.git-feedback[data-kind=error], .git-error { color: var(--c-danger); }
.git-feedback[data-kind=success] { color: var(--c-ok); }
@container git-console (max-width: 680px) {
  .git-page > #git-manager { padding-block: 16px; }
  .git-workspace { grid-template-columns: minmax(0,1fr); gap: 18px; }
  .git-tabs { margin-block: 13px 16px; }
  .git-page .git-commit-jump { display: inline-flex; margin-inline-start: auto; align-self: center; border-color: transparent; }
  .git-side { gap: 16px; }
}
@container git-console (max-width: 430px) {
  .git-header h1 { font-size: 20px; }
  .git-identity > .git-icon { width: 26px; height: 26px; }
  .git-section-head { gap: 8px; }
  .git-tabs { gap: 4px 14px; }
  .git-pr-filters select { field-sizing: content; }
  .git-search { order: 1; flex-basis: 100%; margin: 2px 0 8px; }
  .git-file-open { gap: 7px; padding-inline-start: 8px; }
  .git-file > .git-button { margin-inline-end: 4px; padding-inline: 6px; }
  .git-pr-row { grid-template: "title" auto "meta" auto "link" auto "body" auto / minmax(0,1fr); }
  .git-pr-meta { padding-bottom: 2px; }
  .git-review-link { margin-inline-start: 16px; padding-block: 3px 8px; }
}
@media (max-width: 820px) {
  body.edit:has(#preview-panes:not(.split) .preview-pane.active .git-page) { grid-template-rows: minmax(0,1fr) 0; }
}
@media (pointer: coarse) {
  .git-page :is(.git-button, .git-file-open, .git-pr-open, .git-review-link, summary, select, .git-tabs a) { min-height: 44px; }
  .git-page :is(input:not([type=checkbox]),textarea,select) { font-size: 16px; }
  .git-page .git-file > .git-button, .git-commit-options > summary { min-width: 44px; }
}
`;
