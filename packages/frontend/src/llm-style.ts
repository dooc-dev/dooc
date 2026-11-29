export const LLM_CSS = `
#nav-llm button { width: 100%; border: 0; background: transparent; text-align: left; font: inherit; cursor: pointer; }
body.sidebar-closed #nav-llm .nav-icon { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
body.sidebar-closed #nav-docs .llm-trigger { display: none; }
#llm-chat { box-sizing: border-box; width: 360px; min-width: 300px; flex: 0 0 360px; height: 100dvh; position: sticky; top: 0; display: flex; flex-direction: column; overflow-y: auto; border-left: 1px solid var(--c-line); background: var(--c-bg1); color: var(--c-fg); font: 13px/1.5 var(--font-sans); }
#llm-chat[hidden] { display: none; }
body:has(#llm-chat:not([hidden])) #panel { flex-shrink: 1; min-width: 280px; }
body:has(#llm-chat:not([hidden])) main.editor-workspace { min-width: 340px; }
.llm-header, .llm-actions { display: flex; align-items: center; gap: 8px; }
.llm-header { position: sticky; top: 0; z-index: 2; flex: none; padding: 8px 12px; border-bottom: 1px solid var(--c-line); background: var(--c-bg1); }
.llm-header h2 { margin: 0 auto 0 0; font-size: 14px; font-weight: 600; }
.llm-header button, .llm-actions button { margin: 0; }
.llm-connection { padding: 12px; border-bottom: 1px solid var(--c-line); }
.llm-connection > label { display: flex; align-items: center; gap: 8px; }
.llm-connection select { flex: 1; min-width: 0; }
.llm-destination { display: block; margin-top: 6px; overflow-wrap: anywhere; color: var(--c-fg-muted); font-size: 12px; }
#llm-chat :is(input, select, textarea), .llm-prompt textarea { box-sizing: border-box; max-width: 100%; min-width: 0; padding: 6px 8px; color: var(--c-fg); background: var(--c-bg0); border: 1px solid var(--c-line); border-radius: 4px; font: inherit; }
#llm-chat :is(input, select, textarea):focus-visible, .llm-prompt textarea:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
#llm-chat button:not(.pbtn), .llm-prompt button:not(.pbtn) { padding: 5px 9px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg0); color: var(--c-fg); font: inherit; cursor: pointer; }
#llm-chat button:hover, .llm-prompt button:hover { background: var(--c-raised); }
#llm-chat button:focus-visible, .llm-prompt button:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
#llm-chat button:disabled { opacity: .55; cursor: default; }
.llm-settings { margin-top: 10px; }
.llm-settings summary { cursor: pointer; color: var(--c-fg-muted); }
.llm-settings form { display: grid; gap: 10px; padding-top: 12px; max-height: 46dvh; overflow-y: auto; }
.llm-settings label { display: grid; gap: 4px; }
.llm-settings label.llm-check { display: flex; align-items: center; gap: 8px; }
.llm-settings p, .llm-help { margin: 0; color: var(--c-fg-muted); font-size: 12px; overflow-wrap: anywhere; }
.llm-messages { flex: 1; min-height: 80px; overflow: auto; padding: 16px 12px; }
.llm-message { padding: 0 0 18px; overflow-wrap: anywhere; }
.llm-message > strong { display: block; margin-bottom: 5px; font-size: 12px; color: var(--c-fg-muted); }
.llm-message > div { white-space: pre-wrap; user-select: text; }
.llm-message details, .llm-context details { margin-top: 6px; color: var(--c-fg-muted); font-size: 12px; }
.llm-context { max-height: 180px; overflow: auto; }
.llm-context > div { display: flex; align-items: flex-start; gap: 6px; padding: 5px 0; }
.llm-context details { flex: 1; min-width: 0; }
.llm-context summary, .llm-message summary { cursor: pointer; overflow-wrap: anywhere; }
.llm-context pre, .llm-message pre { max-height: 160px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 11px/1.5 var(--doc-mono); }
.llm-compose { display: grid; gap: 10px; padding: 12px; border-top: 1px solid var(--c-line); }
.llm-compose textarea, .llm-prompt textarea { display: block; width: 100%; min-height: 86px; max-height: 30dvh; resize: vertical; }
.llm-compose textarea::placeholder, .llm-prompt textarea::placeholder { color: var(--c-fg-muted); opacity: 1; }
.llm-actions { flex-wrap: wrap; }
.llm-actions [type="submit"] { margin-left: auto; }
.llm-status { margin: 0; min-height: 18px; font-size: 12px; color: var(--c-fg-muted); overflow-wrap: anywhere; }
.llm-status[data-error="true"] { color: var(--c-danger); }
.llm-suggestions { display: flex; flex-direction: column; max-height: 160px; overflow: auto; }
.llm-suggestions:empty { display: none; }
.llm-suggestions button { text-align: left; overflow-wrap: anywhere; }
.llm-suggestions button:focus { background: var(--c-raised); }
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
.llm-prompt .llm-actions { margin-top: 10px; }
@media (max-width: 1280px) {
  #llm-chat { position: fixed; right: 0; top: 0; z-index: 30; width: min(380px, calc(100vw - 52px)); min-width: 0; }
  body:has(#llm-chat:not([hidden])) #panel { min-width: 0; }
  body:has(#llm-chat:not([hidden])) main.editor-workspace { min-width: 0; }
}
@media (pointer: coarse) { .llm-trigger { min-width: 28px; min-height: 28px; opacity: 1; } }
`;
