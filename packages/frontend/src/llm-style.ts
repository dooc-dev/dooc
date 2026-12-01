export const LLM_CSS = `
#llm-chat { box-sizing: border-box; width: 320px; min-width: 280px; flex: 0 0 320px; height: 100dvh; position: sticky; top: 0; display: flex; flex-direction: column; border-left: 1px solid var(--c-line); background: var(--c-bg1); color: var(--c-fg); font: 13px/1.5 var(--font-sans); }
#llm-chat[hidden] { display: none; }
body:has(#llm-chat:not([hidden]):not(.llm-floating)) #panel { flex-shrink: 1; min-width: 280px; }
body:has(#llm-chat:not([hidden]):not(.llm-floating)) main.editor-workspace { min-width: 320px; }
.llm-header, .llm-actions, .llm-page-header, .llm-key, .llm-model { display: flex; align-items: center; gap: 8px; min-width: 0; }
.llm-header { flex: none; min-height: 36px; padding: 2px 8px; }
.llm-grip { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; min-height: 28px; font-weight: var(--fw-body); }
.llm-grip:focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: -1px; }
.llm-scope { min-width: 0; font-size: 12px; color: var(--c-fg-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.llm-scope:empty { display: none; }
.llm-activity { margin: 0 0 16px; color: var(--c-fg-muted); font-size: 12px; }
.llm-activity[data-error="true"] { color: var(--c-danger); }
:is(#llm-chat, .llm-page) .pbtn { display: inline-flex; align-items: center; justify-content: center; flex: none; margin: 0; text-decoration: none; }
:is(#llm-chat, .llm-page) .pbtn:disabled { opacity: .45; cursor: default; }
:is(#llm-chat, .llm-page) :is(input, select, textarea) { box-sizing: border-box; min-width: 0; max-width: 100%; color: var(--c-fg); background: var(--c-bg0); border: 1px solid var(--c-line); border-radius: 4px; font: inherit; caret-color: var(--c-fg); }
:is(#llm-chat, .llm-page) :is(input, select, textarea, button, a):focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: 1px; }
:is(#llm-chat, .llm-page) :is(input, textarea)::placeholder { color: var(--c-fg-muted); opacity: 1; }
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
.llm-compose { display: grid; gap: 8px; padding: 12px; max-height: 65dvh; overflow: auto; }
.llm-input { position: relative; min-width: 0; border: 1px solid var(--c-line); border-radius: 4px; }
.llm-input:focus-within { border-color: var(--c-fg-muted); }
#llm-chat .llm-input textarea { display: block; width: 100%; min-height: 86px; max-height: 48dvh; resize: none; padding: 8px 28px 8px 8px; border: 0; background: transparent; outline: none; }
.llm-input [data-compose-resize] { position: absolute; top: 0; right: 0; display: grid; place-items: start end; width: 28px; height: 28px; padding: 3px; color: var(--c-fg-muted); background: transparent; border: 0; cursor: ns-resize; touch-action: none; }
.llm-input [data-compose-resize] svg { width: 14px; height: 14px; }
.llm-actions { gap: 4px; padding: 4px; }
.llm-model { position: relative; flex: 0 1 auto; gap: 0; margin-right: auto; padding-right: 24px; border-radius: 4px; cursor: pointer; }
.llm-model:is(:hover, :focus-within) { background: var(--c-raised); }
.llm-model:has(:focus-visible) { outline: 1px solid var(--c-fg-muted); outline-offset: 1px; }
.llm-model::after { content: ""; position: absolute; right: 10px; top: calc(50% - 4px); width: 6px; height: 6px; border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(45deg); pointer-events: none; }
.llm-model .language-select { flex: 1; min-width: 0; }
.llm-model .language-select::after { display: none; }
#llm-chat .llm-model input { field-sizing: content; width: auto; padding-right: 4px; border: 0; background-color: transparent; font-size: 12px; cursor: pointer; }
#llm-chat .llm-model :is(input, [data-llm-settings]):focus-visible { outline: none; }
.llm-model .language-options .llm-model-option { display: flex; align-items: center; gap: 8px; padding-block: 0; padding-right: 0; }
.llm-model-option > :first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.llm-model-key { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 32px; min-height: 30px; color: var(--c-fg-muted); }
.llm-model-key:hover { color: var(--c-fg); background: var(--c-line); }
.llm-status { margin: 0; font-size: 12px; color: var(--c-fg-muted); overflow-wrap: anywhere; }
.llm-status:empty { display: none; }
.llm-status[data-error="true"] { color: var(--c-danger); }
.llm-suggestions { display: flex; flex-direction: column; max-height: 160px; overflow: auto; }
.llm-suggestions:empty { display: none; }
.llm-suggestions button { border: 0; padding: 6px; text-align: left; overflow-wrap: anywhere; background: transparent; color: var(--c-fg); font: inherit; cursor: pointer; }
.llm-suggestions button:is(:hover, :focus-visible) { background: var(--c-raised); }
.llm-page { font: 13px/1.5 var(--font-sans); }
.llm-settings-overlay { box-sizing: border-box; width: min(560px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); padding: 20px; margin: auto; border: 1px solid var(--c-line); border-radius: 6px; background: var(--c-bg1); color: var(--c-fg); overflow: auto; overscroll-behavior: contain; }
.llm-settings-overlay::backdrop { background: transparent; backdrop-filter: none; }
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
.llm-trigger:focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: 1px; }
.llm-fold-tools { display: inline-flex; align-items: center; }
.llm-fold-tools .llm-trigger { margin-left: 0; }
@media (hover: hover) {
  .llm-trigger { opacity: 0; }
  .cm-line:is(:hover, :focus-within) .llm-trigger, .llm-trigger:focus-visible { opacity: 1; }
}
@media (max-width: 1400px) {
  #llm-chat { position: fixed; right: 0; top: 0; z-index: 30; width: min(360px, calc(100vw - 36px)); min-width: 0; }
  body:has(#llm-chat:not([hidden]):not(.llm-floating)) #panel, body:has(#llm-chat:not([hidden]):not(.llm-floating)) main.editor-workspace { min-width: 0; }
}
@media (pointer: coarse) {
  :is(#llm-chat, .llm-page) .pbtn { min-width: 44px; min-height: 44px; }
  :is(#llm-chat, .llm-page) :is(input, select, textarea) { min-height: 44px; font-size: 16px; }
  #llm-chat .llm-model input { font-size: 16px; }
  .llm-model .language-options button, .llm-model-key { min-height: 44px; }
  .llm-model-key { width: 44px; }
  .llm-trigger { min-width: 28px; min-height: 28px; opacity: 1; }
}
#llm-chat.llm-floating { position: fixed; inset: auto; z-index: 30; margin: 0; padding: 0; width: min(360px, calc(100vw - 16px)); height: auto; max-height: min(480px, calc(100dvh - 16px)); min-width: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; backdrop-filter: none; }
#llm-chat.llm-floating::backdrop { background: transparent; backdrop-filter: none; pointer-events: none; }
.llm-floating > :is(.llm-header, .llm-messages, .llm-compose) { background: var(--c-bg0); }
.llm-floating > .llm-compose { max-height: 60%; flex: none; }
.llm-floating > .llm-messages:empty { display: none; }
.llm-floating .llm-grip { cursor: grab; touch-action: none; user-select: none; }
.llm-floating .llm-grip.drag { cursor: grabbing; }
.llm-floating .llm-header .pbtn svg { flex: none; width: 18px; height: 18px; }
:is(#llm-chat, .llm-page) [hidden] { display: none; }
`;
