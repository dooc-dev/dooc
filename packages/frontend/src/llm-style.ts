export const LLM_CSS = `
body.sidebar-closed #nav-docs .llm-trigger { display: none; }
#llm-chat { box-sizing: border-box; width: 320px; min-width: 280px; flex: 0 0 320px; height: 100dvh; position: sticky; top: 0; display: flex; flex-direction: column; border-right: 1px solid var(--c-line); background: var(--c-bg1); color: var(--c-fg); font: 13px/1.5 var(--font-sans); }
#llm-chat[hidden] { display: none; }
body:has(#llm-chat:not([hidden])) :is(#sidebar, #sidebar-resize) { display: none; }
body:has(#llm-chat:not([hidden])) #panel { flex-shrink: 1; min-width: 280px; }
body:has(#llm-chat:not([hidden])) main.editor-workspace { min-width: 320px; }
.llm-header, .llm-actions, .llm-page-header, .llm-key, .llm-model { display: flex; align-items: center; gap: 8px; min-width: 0; }
.llm-header { flex: none; min-height: 36px; padding: 2px 8px; border-bottom: 1px solid var(--c-line); }
.llm-header > span { margin-right: auto; }
.llm-header > .nav-icon { width: 16px; height: 16px; color: var(--c-fg-muted); }
:is(#llm-chat, .llm-page, .llm-prompt) .pbtn { display: inline-flex; align-items: center; justify-content: center; flex: none; margin: 0; text-decoration: none; }
:is(#llm-chat, .llm-page, .llm-prompt) .pbtn:disabled { opacity: .45; cursor: default; }
:is(#llm-chat, .llm-page, .llm-prompt) :is(input, select, textarea) { box-sizing: border-box; min-width: 0; max-width: 100%; color: var(--c-fg); background: var(--c-bg0); border: 1px solid var(--c-line); border-radius: 4px; font: inherit; caret-color: var(--c-accent); }
:is(#llm-chat, .llm-page, .llm-prompt) :is(input, select, textarea, button, a):focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
:is(#llm-chat, .llm-page, .llm-prompt) :is(input, textarea)::placeholder { color: var(--c-fg-muted); opacity: 1; }
.llm-messages { flex: 1; min-height: 0; overflow: auto; padding: 16px 12px; }
.llm-message { padding-bottom: 20px; overflow-wrap: anywhere; }
.llm-message > strong { display: block; margin-bottom: 6px; font-size: 12px; font-weight: 500; color: var(--c-fg-muted); }
.llm-message > div { white-space: pre-wrap; user-select: text; }
.llm-message details, .llm-context details { margin-top: 6px; color: var(--c-fg-muted); font-size: 12px; }
.llm-context { max-height: 160px; overflow: auto; }
.llm-context:empty { display: none; }
.llm-context > div { display: flex; align-items: flex-start; gap: 6px; padding: 4px 0; }
.llm-context details { flex: 1; min-width: 0; }
.llm-context summary, .llm-message summary { cursor: pointer; overflow-wrap: anywhere; }
.llm-context pre, .llm-message pre { max-height: 160px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 11px/1.5 var(--doc-mono); }
.llm-compose { display: grid; gap: 8px; padding: 12px; border-top: 1px solid var(--c-line); max-height: 65dvh; overflow: auto; }
.llm-compose textarea, .llm-prompt textarea { display: block; width: 100%; min-height: 86px; max-height: 25dvh; resize: vertical; padding: 8px; }
.llm-model { gap: 4px; }
.llm-model select { max-width: 45%; padding: 4px; }
.llm-model input { width: 100%; flex: 1; padding: 4px 6px; font-size: 12px; }
.llm-action-spacer { flex: 1; }
.llm-status { margin: 0; font-size: 12px; color: var(--c-fg-muted); overflow-wrap: anywhere; }
.llm-status:empty { display: none; }
.llm-status[data-error="true"] { color: var(--c-danger); }
.llm-suggestions { display: flex; flex-direction: column; max-height: 160px; overflow: auto; }
.llm-suggestions:empty { display: none; }
.llm-suggestions button { border: 0; padding: 6px; text-align: left; overflow-wrap: anywhere; background: transparent; color: var(--c-fg); font: inherit; cursor: pointer; }
.llm-suggestions button:is(:hover, :focus-visible) { background: var(--c-raised); }
.llm-page { font: 13px/1.5 var(--font-sans); }
.llm-page-header { margin-bottom: 20px; }
.llm-page-header h1 { margin: 0 auto 0 0; padding: 0; border: 0; color: var(--c-fg); font-size: 18px; font-weight: 500; }
.llm-providers { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.llm-provider { min-width: 0; margin: 0; padding: 4px 12px 10px; border: 1px solid var(--c-line); border-radius: 8px; }
.llm-provider legend { padding: 0 6px; color: var(--c-fg); font-size: 13px; font-weight: 500; }
.llm-provider [data-saved] { display: inline-flex; color: var(--c-fg-muted); }
.llm-key > svg { flex: none; width: 16px; height: 16px; color: var(--c-fg-muted); }
:is(.llm-page, #llm-providers) .llm-key input { flex: 1; width: 100%; padding: 6px 4px; border: 0; background: transparent; }
.llm-provider .llm-status:not(:empty) { margin-top: 8px; }
.llm-cache-note { margin: 16px 0 0; color: var(--c-fg-muted); font-size: 12px; }
.llm-trigger { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 24px; height: 24px; padding: 3px; margin-left: 4px; border: 0; border-radius: 4px; background: transparent; color: var(--doc-fg-3, var(--c-fg-muted)); cursor: pointer; vertical-align: middle; }
.llm-trigger svg { width: 16px; height: 16px; }
.llm-trigger:hover { color: var(--doc-accent, var(--c-accent)); background: var(--c-raised); }
.llm-trigger:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 1px; }
.llm-fold-tools { display: inline-flex; align-items: center; }
.llm-fold-tools .llm-trigger { margin-left: 0; }
@media (hover: hover) {
  .llm-trigger { opacity: 0; }
  :is(h1, h2, h3, h4, h5, h6, li, summary, .doc-title, .codeblk-head, .resource-download-tools, .nav-row, .cm-line):is(:hover, :focus-within) .llm-trigger, .llm-trigger:focus-visible { opacity: 1; }
}
.llm-prompt { position: fixed; inset: auto; box-sizing: border-box; width: min(320px, calc(100vw - 24px)); margin: 0; padding: 12px; border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg1); color: var(--c-fg); font: 13px/1.5 var(--font-sans); }
.llm-prompt > strong { display: block; margin-bottom: 10px; overflow-wrap: anywhere; }
.llm-prompt .llm-actions { margin-top: 8px; justify-content: flex-end; }
@media (max-width: 1100px) {
  #llm-chat { position: fixed; left: 0; top: 0; z-index: 30; width: min(360px, calc(100vw - 36px)); min-width: 0; }
  body:has(#llm-chat:not([hidden])) #panel, body:has(#llm-chat:not([hidden])) main.editor-workspace { min-width: 0; }
}
@media (pointer: coarse) {
  :is(#llm-chat, .llm-page, .llm-prompt) .pbtn { min-width: 44px; min-height: 44px; }
  :is(#llm-chat, .llm-page, .llm-prompt) :is(input, select, textarea) { min-height: 44px; font-size: 16px; }
  .llm-trigger { min-width: 28px; min-height: 28px; opacity: 1; }
}
:is(#llm-chat, .llm-page, .llm-prompt) [hidden] { display: none; }
`;
