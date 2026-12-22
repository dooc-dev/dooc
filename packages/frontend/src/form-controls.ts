// Generate the same rules for editor markup and isolated host controls.
export const CHECKBOX_CSS = `input[type="checkbox"] { appearance: none; position: relative; display: inline-block; flex: none; width: 15px; height: 15px; margin: 0; vertical-align: middle; border: 1px solid var(--c-fg-muted); border-radius: 4px; background: transparent; cursor: pointer; }
input[type="checkbox"]:checked { border-color: var(--c-accent); }
input[type="checkbox"]:checked::after { content: ""; position: absolute; left: 4px; top: 1px; width: 4px; height: 8px; border: solid var(--c-accent); border-width: 0 2px 2px 0; transform: rotate(45deg); }
input[type="checkbox"]:indeterminate::after { content: ""; position: absolute; left: 3px; top: 6px; width: 7px; border-top: 2px solid var(--c-accent); }
input[type="checkbox"]:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 3px; }
input[type="checkbox"]:disabled { opacity: .5; cursor: default; }
@media (forced-colors: active) { input[type="checkbox"] { appearance: auto; } input[type="checkbox"]::after { display: none; } }`;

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
