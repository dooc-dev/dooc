// Generate the same rules for editor markup and isolated host controls.
export const CHECKBOX_CSS = `input[type="checkbox"] { appearance: none; position: relative; display: inline-block; flex: none; width: 15px; height: 15px; margin: 0; vertical-align: middle; border: 1px solid var(--c-fg-muted); border-radius: 4px; background: transparent; cursor: pointer; }
input[type="checkbox"]:checked { border-color: var(--c-accent); }
input[type="checkbox"]:checked::after { content: ""; position: absolute; left: 4px; top: 1px; width: 4px; height: 8px; border: solid var(--c-accent); border-width: 0 2px 2px 0; transform: rotate(45deg); }
input[type="checkbox"]:indeterminate::after { content: ""; position: absolute; left: 3px; top: 6px; width: 7px; border-top: 2px solid var(--c-accent); }
input[type="checkbox"]:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 3px; }
input[type="checkbox"]:disabled { opacity: .5; cursor: default; }
@media (forced-colors: active) { input[type="checkbox"] { appearance: auto; } input[type="checkbox"]::after { display: none; } }`;

// Keep form values and keyboard handling on the native control. List boxes have no popup.
const dropdown = 'select:where(:not([multiple], [size]:not([size="0"], [size="1"]), [hidden]))';
export const SELECT_CSS = `
@media (forced-colors: none) {
  ${dropdown} :is(option, optgroup) { color: var(--doc-fg, CanvasText); background: var(--doc-panel, Canvas); }
  @supports (appearance: base-select) and selector(select::picker(select)) {
    ${dropdown}, ${dropdown}::picker(select) { appearance: base-select; }
    ${dropdown} { min-width: 0; cursor: pointer; text-overflow: ellipsis; }
    ${dropdown}:disabled { cursor: default; }
    ${dropdown}::picker-icon { content: ""; flex: none; box-sizing: content-box; width: 6px; height: 6px;
      margin: -3px 4px 0 6px; border: solid currentColor; border-width: 0 1px 1px 0; transform: rotate(45deg); }
    ${dropdown}::picker(select) { box-sizing: border-box; padding: 4px; margin-block: 4px;
      min-width: min(max(148px, anchor-size(width)), 100vw - 16px); max-width: calc(100vw - 16px);
      max-height: min(360px, 100dvh - 16px); overflow: auto; overscroll-behavior: contain;
      border: 1px solid var(--doc-border-2, ButtonBorder); border-radius: 6px;
      color: var(--doc-fg, CanvasText); background: var(--doc-panel, Canvas);
      box-shadow: 0 8px 24px var(--c-shadow, #0003); }
    ${dropdown} option:not([hidden]) { display: flex; gap: 8px; align-items: center; padding: 6px 8px;
      border-radius: 4px; white-space: normal; overflow-wrap: anywhere; cursor: pointer;
      font: 13px/18px var(--font-sans, system-ui, sans-serif); }
    ${dropdown} option:enabled:is(:hover, :focus-visible) { background: var(--doc-panel-2, ButtonFace); }
    ${dropdown} option:focus-visible { outline: 1px solid var(--doc-fg-2, Highlight); outline-offset: -1px; }
    ${dropdown} option:disabled { color: var(--doc-fg-3, GrayText); cursor: default; }
    ${dropdown} option::checkmark { order: 1; margin-inline-start: auto; color: var(--doc-accent, Highlight); }
  }
}`;

export const compactCheckbox = (
    selector: string,
) => `${selector} { flex: none; width: 14px; height: 14px; margin: 0; padding: 0; border-color: var(--c-fg-muted); border-radius: 3px; background: transparent; }
${selector}:checked { border-color: var(--c-fg-muted); }
${selector}:checked::after { left: 4px; top: 1px; width: 3px; height: 7px; border-color: var(--c-fg); border-width: 0 1.5px 1.5px 0; }
${selector}:indeterminate::after { left: 50%; top: 50%; width: 7px; height: 0; border: 0; border-top: 1.5px solid var(--c-fg); transform: translate(-50%, -50%); }
${selector}:focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: 3px; }`;

export const composeFrame = (
    selector: string,
) => `${selector} { position: relative; min-width: 0; border: 1px solid var(--c-line); border-radius: 4px; }
${selector}:focus-within { border-color: var(--c-fg-muted); }`;

/** Shared look of text fields, selects and textareas. Keep the selector to one compound list. */
export const textField = (
    selector: string,
) => `${selector} { box-sizing: border-box; width: 100%; min-width: 0; min-height: 34px; padding: 5px 8px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--field-surface, var(--c-bg1)); color: var(--c-fg); font: inherit; font-weight: var(--fw-body); }
${selector}::placeholder { color: var(--c-fg-faint); opacity: 1; }
${selector}:focus { border-color: var(--c-fg-muted); outline: 2px solid transparent; }`;

/** Build a field whose title sits in its top border line. */
export const titledField = (title: string, control: HTMLElement): HTMLLabelElement => {
    const label = document.createElement("label");
    label.className = "titled-field";
    const caption = document.createElement("span");
    caption.className = "field-title";
    caption.textContent = title;
    label.append(caption, control);
    return label;
};

// The repeated class outranks the element rules of the toolbars and forms that hold fields.
const TITLED_CONTROL =
    ":is(.titled-field.titled-field, .titled-field > .language-select) > :is(input, select, textarea)";
export const TITLED_FIELD_CSS = `
.titled-field.titled-field { position: relative; display: block; min-width: 0; margin: 7px 0 0; font-weight: var(--fw-body); }
.titled-field.titled-field[hidden] { display: none; }
.titled-field > .field-title { position: absolute; z-index: 1; top: -7px; left: 7px; box-sizing: border-box; max-width: calc(100% - 14px); overflow: hidden; padding: 0 4px; background: var(--field-surface, var(--c-bg1)); color: var(--c-fg-muted); font: 11px/14px var(--font-sans); text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
${textField(TITLED_CONTROL)}
${TITLED_CONTROL} { min-height: 36px; padding-top: 8px; }
${TITLED_CONTROL}:is(:hover, :focus-visible) { background: var(--field-surface, var(--c-bg1)); }
.titled-field.titled-field > .language-select > .language-select-input { padding-right: 26px; }
.titled-field > .language-select::after { top: 13px; }
.titled-field.titled-field > textarea { display: block; min-height: 60px; }
`;

export const primaryAction = (
    selector: string,
) => `${selector} { border-color: transparent; color: var(--c-bg0); background: var(--c-fg); font-weight: 600; }
${selector}:enabled:hover { background: var(--c-fg-muted); }
${selector}:disabled { opacity: .55; cursor: default; }`;

export const OVERVIEW_CONTROL_CSS = `
${CHECKBOX_CSS}
${compactCheckbox('input[type="checkbox"]')}
${composeFrame(".dooc-compose")}
${primaryAction(".dooc-primary")}
`;
