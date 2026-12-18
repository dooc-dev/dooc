/**
 * Page-wide layout states, mirrored from the DOM as classes on `body`.
 *
 * A `:has()` on `body` or the editor panel is re-evaluated for every change beneath it, and
 * a rule that continues to descendants makes each change restyle most of the page. A class
 * only changes when the state does.
 */
export const LAYOUT_STATES = {
    panel: "#panel",
    "panel-drag": "#resize.drag",
    "plugin-resize": ".plugin-resize.drag",
    "search-docked": "#doc-search.search-docked[open]",
    "link-graph": "#preview-panes:not(.split) .preview-content:not([hidden]) > .link-graph-page",
    "link-graph-details": "#panel > .link-graph-details",
    "git-page": "#preview-panes:not(.split) .preview-pane.active .git-page",
    "branch-conflicts": "#panel .branch-conflicts:not([hidden])",
    "textfile-locked": '#file-editor:is(form), #file-editor .cm-content[contenteditable="false"]',
    "llm-docked": "#llm-chat:not([hidden]):not(.llm-floating)",
} as const;

export type LayoutState = keyof typeof LAYOUT_STATES;

// Neither an element with this id nor one with this class exists, so `:not()` always holds.
const weight = (ids: number, classes: number): string =>
    ":not(#_)".repeat(ids) + ":not(._)".repeat(classes);

/**
 * Selector for a state that holds. `ids` and `classes` give it the specificity of the
 * `:has()` argument it stands for, so that it ranks among other rules as that form would.
 */
export const stateOn = (state: LayoutState, ids = 0, classes = 0): string =>
    `:where(.state-${state})${weight(ids, classes)}`;

/** Selector for a state that does not hold, weighted like `stateOn`. */
export const stateOff = (state: LayoutState, ids = 0, classes = 0): string =>
    `:not(:where(.state-${state}))${weight(ids, classes)}`;

/** Runs in the page as source text: keep it free of references to this module. */
export function mountLayoutStates(states: readonly (readonly [string, string])[]): void {
    const body = document.body;
    const sync = (): void => {
        for (const [state, selector] of states) {
            const name = `state-${state}`;
            const on = document.querySelector(selector) !== null;
            if (body.classList.contains(name) !== on) body.classList.toggle(name, on);
        }
    };
    sync();
    // Observer callbacks run before the next paint, so a state never lags behind its source.
    new MutationObserver(sync).observe(body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class", "hidden", "open", "contenteditable"],
    });
}
