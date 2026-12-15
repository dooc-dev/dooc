const darkCanvas = "color-scheme: dark; --c-bg0:#101316;";
const lightCanvas = "color-scheme: light; --c-bg0:#ffffff;";

// Keep the canvas painted even while the main stylesheet or embedded fonts are arriving.
export const INITIAL_THEME_CSS = `
:root { ${darkCanvas} background:var(--c-bg0); }
@media (prefers-color-scheme: light) { :root:not([data-theme="dark"]) { ${lightCanvas} } }
:root[data-theme="light"] { ${lightCanvas} }`;

export const DARK_C = `
  ${darkCanvas} --c-bg1:#16191d; --c-surface:#1b1f24; --c-raised:#22272d;
  --c-line:#2a3037; --c-line-soft:#22272c;
  --c-fg:#f5f6f7; --c-fg-muted:#b4bac0; --c-fg-faint:#8a939b; --fw-body:400;
  --c-accent:var(--project-accent,#e65100); --c-ok:#66b985; --c-danger:#ef8075; --c-warn:#d6a850; --c-info:#87abe0;
  --c-shadow:rgba(0,0,0,.4);
  --doc-fg-4:#525a66; --doc-accent-2:#4a8bff; --doc-accent-fg:#ffffff;
  --doc-ok-2:#56d364; --doc-warn-2:#ffc14d; --doc-danger-2:#ff7a7a; --doc-info-2:#79b0ff;`;
export const LIGHT_C = `
  ${lightCanvas} --c-bg1:#f5f7f9; --c-surface:#fbfcfd; --c-raised:#e9edf2;
  --c-line:#d5dae0; --c-line-soft:#e4e8ec;
  --c-fg:#1a1e23; --c-fg-muted:#5a636c; --c-fg-faint:#687079; --fw-body:400;
  --c-accent:var(--project-accent,#c24800); --c-ok:#2f7d4f; --c-danger:#b23c31; --c-warn:#8a6516; --c-info:#3a6ea5;
  --c-shadow:rgba(15,23,32,.14);
  --doc-fg-4:#9099a8; --doc-accent-2:#0277bd; --doc-accent-fg:#ffffff;
  --doc-ok-2:#2ea043; --doc-warn-2:#f59f00; --doc-danger-2:#f04848; --doc-info-2:#4a8bff;`;

/** Run in the head before any themed content can be painted. */
export const initializeThemes = (themes = ["light", "dark"], resource = false): void => {
    const root = document.documentElement;
    const read = (key: string): string => {
        try {
            const value = localStorage.getItem(key);
            return value === "light" || value === "dark" ? value : "auto";
        } catch {
            return "auto";
        }
    };
    const stored = read("docs-preview:theme");
    const preview =
        themes.length === 1 ? (themes[0] ?? "auto") : themes.includes(stored) ? stored : "auto";
    root.dataset.editorTheme = read("docs-editor:theme");
    root.dataset.theme = resource ? root.dataset.editorTheme : preview;
    if (resource) root.dataset.previewTheme = preview;
    else delete root.dataset.previewTheme;
};

/** Self-contained because published readers embed this function directly. */
export const mountThemePickers = (
    icons: Record<string, string>,
    themes = ["light", "dark"],
): void => {
    const root = document.documentElement;
    let documentChoices: string[];
    let documentDefault: string;
    const configure = (values = ["light", "dark"]) => {
        documentChoices = values.length === 1 ? values : ["auto", ...values];
        documentDefault = root.dataset.previewTheme ?? root.dataset.theme ?? "auto";
        if (!documentChoices.includes(documentDefault))
            documentDefault = documentChoices[0] ?? "auto";
        root.dataset.editorTheme ??= "auto";
        const resource = root.dataset.previewTheme !== undefined;
        const pane = document.querySelector<HTMLElement>(".preview-pane.active");
        if (pane) {
            pane.classList.toggle("resources-pane", resource);
            pane.dataset.previewTheme = documentDefault;
            delete root.dataset.previewTheme;
        }
        if (!resource) root.dataset.theme = documentDefault;
    };
    configure(themes);
    const t = (key: string): string =>
        (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(key) ??
        key;
    const popup = document.createElement("div");
    popup.className = "theme-picker";
    popup.id = "theme-picker";
    popup.popover = "auto";
    popup.setAttribute("role", "menu");
    document.body.append(popup);
    let trigger: HTMLButtonElement | undefined;
    const target = (button: HTMLButtonElement): HTMLElement =>
        button.dataset.themePicker === "editor"
            ? root
            : (button.closest<HTMLElement>(".preview-pane") ??
              document.querySelector<HTMLElement>(".preview-pane.active") ??
              root);
    const current = (button: HTMLButtonElement): string =>
        button.dataset.themePicker === "editor"
            ? (root.dataset.editorTheme ?? "auto")
            : (target(button).dataset.previewTheme ?? target(button).dataset.theme ?? "auto");
    const sync = (): void => {
        for (const pane of document.querySelectorAll<HTMLElement>(".preview-pane")) {
            if (pane.classList.contains("resources-pane")) {
                pane.dataset.previewTheme ??= pane.dataset.theme ?? documentDefault;
            } else if (pane.dataset.previewTheme !== undefined) {
                pane.dataset.theme = pane.dataset.previewTheme;
                delete pane.dataset.previewTheme;
            }
        }
        for (const pane of document.querySelectorAll<HTMLElement>(
            ".resources-pane, .pane-resource, #panel",
        ))
            if (pane.dataset.theme !== root.dataset.editorTheme)
                pane.dataset.theme = root.dataset.editorTheme;
        for (const pane of document.querySelectorAll<HTMLElement>(
            ".preview-pane:not(.resources-pane)",
        ))
            if (!documentChoices.includes(pane.dataset.theme ?? ""))
                pane.dataset.theme = documentDefault;
        // The canvas and sidebar follow the active surface. Keep each pane's own choice.
        const active = document.querySelector<HTMLElement>(".preview-pane.active");
        if (active?.dataset.theme && root.dataset.theme !== active.dataset.theme)
            root.dataset.theme = active.dataset.theme;
        const sidebar = document.getElementById("sidebar");
        if (sidebar && sidebar.dataset.theme !== root.dataset.theme)
            sidebar.dataset.theme = root.dataset.theme;
        for (const button of document.querySelectorAll<HTMLButtonElement>("[data-theme-picker]")) {
            const value = current(button);
            const markup = icons[value === "auto" ? "" : value] ?? "";
            const valueLabel = button.querySelector<HTMLElement>("[data-picker-value]");
            if (button.dataset.themeIcon !== value) {
                const icon = valueLabel
                    ? button.closest(".editor-setting")?.querySelector("[data-setting-theme-icon]")
                    : button;
                if (icon) icon.innerHTML = markup;
                button.dataset.themeIcon = value;
            }
            const name = t(value === "auto" ? "Auto" : value === "light" ? "Light" : "Dark");
            if (valueLabel && valueLabel.textContent !== name) valueLabel.textContent = name;
            const label = t(
                button.dataset.themePicker === "editor" ? "Editor theme" : "Preview theme",
            );
            const description = `${label}: ${name}`;
            // The sidebar temporarily removes the native title while its tooltip is open.
            if (button.getAttribute("aria-label") !== description) {
                button.title = description;
                button.setAttribute("aria-label", description);
            }
            button.setAttribute("aria-haspopup", "menu");
            button.setAttribute("aria-controls", popup.id);
        }
    };
    document.addEventListener("click", (event) => {
        const button =
            event.target instanceof Element
                ? event.target.closest<HTMLButtonElement>("[data-theme-picker]")
                : null;
        if (!button) return;
        if (trigger === button && popup.matches(":popover-open")) {
            popup.hidePopover();
            return;
        }
        if (popup.matches(":popover-open")) popup.hidePopover();
        trigger = button;
        popup.dataset.theme = current(button);
        popup.replaceChildren();
        for (const value of button.dataset.themePicker === "editor"
            ? ["auto", "light", "dark"]
            : documentChoices) {
            const option = document.createElement("button");
            option.type = "button";
            option.dataset.value = value;
            option.setAttribute("role", "menuitemradio");
            option.setAttribute("aria-checked", String(value === current(button)));
            option.innerHTML = icons[value === "auto" ? "" : value] ?? "";
            option.append(
                document.createTextNode(
                    t(value === "auto" ? "Auto" : value === "light" ? "Light" : "Dark"),
                ),
            );
            popup.append(option);
        }
        const rect = button.getBoundingClientRect();
        popup.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - 156))}px`;
        const above = innerHeight - rect.bottom < 140 && rect.top > innerHeight - rect.bottom;
        popup.style.top = above ? "auto" : `${rect.bottom + 6}px`;
        popup.style.bottom = above ? `${innerHeight - rect.top + 6}px` : "auto";
        popup.showPopover();
        button.setAttribute("aria-expanded", "true");
        popup.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    });
    popup.addEventListener("click", (event) => {
        const option =
            event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-value]")
                : null;
        if (!option || !trigger) return;
        const value = option.dataset.value ?? "auto";
        const editor = trigger.dataset.themePicker === "editor";
        if (editor) root.dataset.editorTheme = value;
        else {
            const pane = target(trigger);
            if (pane.classList.contains("resources-pane")) pane.dataset.previewTheme = value;
            else pane.dataset.theme = value;
            documentDefault = value;
        }
        try {
            localStorage.setItem(editor ? "docs-editor:theme" : "docs-preview:theme", value);
        } catch {
            /* Theme selection still works without persistence. */
        }
        popup.hidePopover();
        trigger.focus();
        sync();
    });
    popup.addEventListener("keydown", (event) => {
        const options = [...popup.querySelectorAll<HTMLButtonElement>("button")];
        const index = options.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            options[
                (index + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length
            ]?.focus();
        }
        if (event.key === "Escape") trigger?.focus();
    });
    popup.addEventListener("toggle", () => {
        if (!popup.matches(":popover-open")) trigger?.setAttribute("aria-expanded", "false");
    });
    document.addEventListener("docs:ui-language", sync);
    // The shell already has a pane when the selected workspace's outline arrives.
    document.addEventListener("dooc:startup-themes", (event) => {
        configure((event as CustomEvent<string[] | null>).detail ?? undefined);
        if (popup.matches(":popover-open")) popup.hidePopover();
        sync();
    });
    document.addEventListener("dooc:document-changed", () => queueMicrotask(sync));
    new MutationObserver(sync).observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-theme", "data-editor-theme"],
    });
    sync();
};
