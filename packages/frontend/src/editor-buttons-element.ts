export const EDITOR_BUTTONS = "dooc:editor-buttons";
export const EDITOR_BUTTONS_READY = "dooc:editor-buttons-ready";

export interface EditorButton {
    icon: string;
    tooltip: string;
    size?: `1:${number}` | "1:inf";
    /** Choices share one trigger. The host marks the active item in each group. */
    choice?: { group: string; label: string; selected: boolean; openLabel?: string };
    onOpen?: () => void;
    action: () => void;
}

type EditorButtonView = Omit<EditorButton, "action" | "onOpen">;

function isEditorButtonView(value: unknown): value is EditorButtonView {
    if (!value || typeof value !== "object") return false;
    const { icon, tooltip, size, choice } = value as Partial<EditorButtonView>;
    return (
        typeof icon === "string" &&
        /<svg[\s/>]/i.test(icon) &&
        typeof tooltip === "string" &&
        !!tooltip.trim() &&
        (choice === undefined ||
            (typeof choice?.group === "string" &&
                !!choice.group.trim() &&
                typeof choice.label === "string" &&
                !!choice.label.trim() &&
                (choice.openLabel === undefined ||
                    (typeof choice.openLabel === "string" && !!choice.openLabel.trim())) &&
                typeof choice.selected === "boolean")) &&
        (size === undefined ||
            size === "1:inf" ||
            (typeof size === "string" &&
                /^1:[1-9]\d*$/.test(size) &&
                Number.isSafeInteger(Number(size.slice(2)))))
    );
}

export function assertEditorButton(button: EditorButton): void {
    if (
        !isEditorButtonView(button) ||
        typeof button.action !== "function" ||
        (button.choice?.openLabel !== undefined && typeof button.onOpen !== "function")
    )
        throw new TypeError("Expected an SVG icon, tooltip, action and valid button size");
}

declare global {
    interface HTMLElementTagNameMap {
        "dooc-sidebar-popover": HTMLElement & {
            readonly open: boolean;
            show(): void;
            close(): void;
        };
        "dooc-editor-buttons": HTMLElement & {
            readonly supportsChoices: true;
            set buttons(value: readonly EditorButton[]);
        };
    }
}

// Direct SDK consumers can serve the element without importing application styles.
const fallbackScrollbars = `
@media (forced-colors: none) {
  * { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--c-fg-muted, currentColor) 55%, transparent) transparent; }
}`;

const style = `
:host { --cell: 36px; display: block; height: var(--cell); min-width: 0; }
:host([hidden]), :host(:not([data-buttons])) { display: none; }
.row { display: flex; width: 100%; height: var(--cell); overflow: auto hidden; scrollbar-width: none;
  overscroll-behavior-x: contain; border-radius: 6px; background: var(--c-bg1, Canvas); }
button { box-sizing: border-box; display: grid; place-items: center; flex: 0 0 calc(var(--span, 1) * var(--cell));
  min-width: var(--cell); height: var(--cell); margin: 0; padding: 0 5px; border: 0;
  border-radius: 5px; background: transparent; color: var(--c-fg-muted, ButtonText); cursor: pointer; }
button.fill { flex: 1 0 var(--cell); }
button:hover, button:focus-visible { background: var(--c-raised, ButtonFace); }
button:focus-visible { outline: 2px solid var(--c-accent, Highlight); outline-offset: -3px; }
img { display: block; height: 18px; max-width: 100%; object-fit: contain; pointer-events: none; }
:host([collapsed]:not([data-choices])) .row { position: fixed; width: var(--cell); transition: width var(--sidebar-motion, 200ms ease-out); }
:host([collapsed]:not([data-choices])) .row:is(:hover, :has(:focus-visible)) {
  width: min(var(--editor-buttons-width, 244px), calc(100vw - 16px)); }
:host([collapsed]:not([data-choices])) .row:not(:hover, :has(:focus-visible)) { overflow: clip; }
:host([collapsed]:not([data-choices])) .row:not(:hover, :has(:focus-visible)) button:first-child { flex: 0 0 var(--cell); }
button { font: inherit; }
:host([data-choices]) { --cell: 52px; margin: 6px 8px 0; font: var(--fw-body, 400) 13px/18px var(--font-sans, system-ui, sans-serif); }
:host([data-choices]) .row { position: static; width: 100%; background: transparent; }
.row .trigger, .options button { display: flex; align-items: center; gap: 9px; text-align: start;
  color: var(--c-fg, CanvasText); padding-inline: 8px; border-radius: 5px; }
.row .trigger { flex: 1; min-width: 0; background: var(--c-raised, ButtonFace); }
.trigger:is(:hover, :focus-visible, [aria-expanded=true]) { background: var(--c-line, ButtonFace); }
.pair { display: flex; align-items: center; flex: none; }
.pair img { width: 26px; height: 26px; border-radius: 7px; }
.pair img:first-child { border-radius: 50%; }
.pair img + img { width: 21px; height: 21px; margin: 12px 0 0 -8px; border-radius: 6px;
  box-shadow: 0 0 0 2px var(--c-raised, Canvas); }
.names, .options button span { min-width: 0; flex: 1; }
.names span, .options button span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.names span:first-child { font-weight: 600; }
.names span + span { font-size: 12px; color: var(--c-fg-muted, GrayText); }
.trigger::after { content: ""; width: 6px; height: 6px; border: solid currentColor; border-width: 0 1.5px 1.5px 0;
  transform: rotate(225deg); margin: 4px 5px 0 0; }
:host([collapsed]) .row .trigger { flex: 1; justify-content: center; padding: 0; }
:host([collapsed]) .pair img:first-child { width: 22px; height: 22px; }
:host([collapsed]) .pair img + img { width: 18px; height: 18px; margin-left: -10px; }
:host([collapsed]) .names, :host([collapsed]) .trigger::after { display: none; }
.options { position: fixed; inset: auto; margin: 0; box-sizing: border-box; width: min(244px, 100vw - 16px);
  overflow: auto; overscroll-behavior: contain; padding: 16px 10px 10px; border: 1px solid var(--c-line, GrayText);
  border-radius: 5px; color: var(--c-fg, CanvasText); background: var(--c-surface, Canvas);
  box-shadow: 0 8px 24px var(--c-shadow, #0002); }
.options details + details { margin-top: 16px; }
.options img { width: 18px; height: 18px; flex: none; border-radius: 4px; }
.options details:first-child img { border-radius: 50%; }
.options summary { position: relative; display: flex; align-items: center; gap: 8px; min-height: 32px;
  box-sizing: border-box; padding: 6px 26px 4px 8px; list-style: none; cursor: pointer;
  border: 1px solid var(--c-line, GrayText); border-radius: 5px; }
.options summary::-webkit-details-marker { display: none; }
.options summary > span { flex: 1; min-width: 0; }
.options summary strong { position: absolute; top: -7px; left: 7px; padding: 0 4px; font: 11px/14px var(--font-sans, system-ui);
  background: var(--c-surface, Canvas); color: var(--c-fg-muted, GrayText); }
.options summary strong:only-child { position: static; background: transparent; font: inherit; }
.options summary span span { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.options summary::after { content: ""; position: absolute; right: 10px; top: calc(50% - 5px); width: 6px; height: 6px;
  border: solid currentColor; border-width: 0 1px 1px 0; transform: rotate(45deg); }
.options details[open] summary::after { transform: rotate(225deg); top: calc(50% - 2px); }
.options summary + * { margin-top: 4px; }
.options button { width: 100%; height: 32px; min-width: 0; gap: 8px; border-radius: 4px; }
.options :is(button, summary):hover, .options :focus-visible { background: var(--c-raised, ButtonFace); }
.options :focus-visible { outline: 1px solid var(--c-fg-muted, GrayText); outline-offset: -1px; }
.choice-row { display: flex; align-items: center; }
.choice-row button:first-child { flex: 1; }
.choice-row button.open { flex: 0 0 32px; justify-content: center; color: var(--c-fg-muted, GrayText); font-size: 16px; }
.options button[aria-current] { text-decoration: underline; text-underline-offset: 3px; cursor: default; }
@media (pointer: coarse) { .options button, .options summary { min-height: 44px; }
  .choice-row button.open { flex-basis: 44px; } }
@media (prefers-reduced-motion: reduce) { :host([collapsed]:not([data-choices])) .row { transition: none; } }
`;

function buttonIcon(item: EditorButton) {
    const icon = document.createElement("img");
    icon.alt = "";
    const svg = item.icon.replace(
        /<svg\b(?![^>]*\sxmlns\s*=)/i,
        '<svg xmlns="http://www.w3.org/2000/svg"',
    );
    icon.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return icon;
}

type ChoiceButton = EditorButton & Required<Pick<EditorButton, "choice">>;

function choiceButton(items: readonly ChoiceButton[], panel: HTMLElement) {
    const groups = new Map<string, ChoiceButton[]>();
    for (const item of items) {
        const key = item.choice.group;
        const choices = groups.get(key);
        if (choices) choices.push(item);
        else groups.set(key, [item]);
    }
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "trigger";
    trigger.popoverTargetElement = panel;
    const icons = document.createElement("span");
    icons.className = "pair";
    const names = document.createElement("span");
    names.className = "names";
    const labels = [];
    for (const [group, choices] of groups) {
        const first = choices[0];
        if (!first) continue;
        const selected = choices.find((item) => item.choice.selected);
        const name = document.createElement("span");
        name.textContent = selected?.choice.label ?? group;
        labels.push(selected ? `${group} · ${name.textContent}` : group);
        if (icons.childElementCount < 2) {
            icons.append(buttonIcon(selected ?? first));
            names.append(name);
        }
        const section = document.createElement("details");
        section.name = "sidebar-choices";
        section.ariaLabel = group;
        const summary = document.createElement("summary");
        const description = document.createElement("span");
        const heading = document.createElement("strong");
        heading.textContent = group;
        description.append(heading);
        if (selected) {
            summary.append(buttonIcon(selected));
            const value = document.createElement("span");
            value.textContent = selected.choice.label;
            description.append(value);
        }
        summary.append(description);
        section.append(summary);
        for (const item of choices) {
            const button = document.createElement("button");
            button.type = "button";
            button.title = item.tooltip;
            const text = document.createElement("span");
            text.textContent = item.choice.label;
            button.append(buttonIcon(item), text);
            if (item.choice.selected) {
                button.ariaCurrent = "true";
                button.disabled = true;
            }
            button.onclick = () => {
                panel.hidePopover();
                item.action();
            };
            if (item.choice.openLabel && item.onOpen) {
                const row = document.createElement("div");
                row.className = "choice-row";
                const open = document.createElement("button");
                open.type = "button";
                open.className = "open";
                open.title = open.ariaLabel = item.choice.openLabel;
                open.textContent = "↗";
                open.onclick = () => {
                    panel.hidePopover();
                    item.onOpen?.();
                };
                row.append(button, open);
                section.append(row);
            } else section.append(button);
        }
        panel.append(section);
    }
    trigger.title = trigger.ariaLabel = labels.join(", ");
    trigger.append(icons, names);
    const position = () => {
        const rect = trigger.getBoundingClientRect();
        panel.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - 252))}px`;
        panel.style.bottom = `${innerHeight - rect.top + 6}px`;
        panel.style.maxHeight = `${Math.max(0, rect.top - 14)}px`;
    };

    panel.onbeforetoggle = (event) => {
        if (event.newState === "open") {
            for (const section of panel.querySelectorAll("details")) section.open = false;
            position();
        }
    };
    panel.ontoggle = () => {
        trigger.ariaExpanded = String(panel.matches(":popover-open"));
    };
    return trigger;
}

/** Mount host-owned DOM without extending the cross-origin button protocol. */
export function defineSidebarPopover(scrollbars = fallbackScrollbars): void {
    if (customElements.get("dooc-sidebar-popover")) return;
    customElements.define(
        "dooc-sidebar-popover",
        class extends HTMLElement {
            #panel = document.createElement("div");
            #trigger = document.createElement("slot");
            #anchor: HTMLButtonElement | undefined;

            constructor() {
                super();
                const styles = document.createElement("style");
                styles.textContent = `
${scrollbars}
:host { display: block; flex: none; min-width: 0; }
:host([hidden]) { display: none; }
::slotted(button[slot="trigger"]) { width: 100%; }
[popover] { position: fixed; inset: auto; margin: 0; box-sizing: border-box;
  width: min(var(--dooc-popover-width, 264px), 100vw - 16px); overflow: auto;
  overscroll-behavior: contain; padding: 10px; border: 1px solid var(--c-line, GrayText);
  border-radius: 6px; color: var(--c-fg, CanvasText); background: var(--c-surface, Canvas);
  font: 13px/1.4 var(--font-sans, system-ui); box-shadow: 0 8px 24px var(--c-shadow, #0002); }`;
                this.#trigger.name = "trigger";
                this.#trigger.onslotchange = () => this.#bind();
                this.#panel.popover = "auto";
                this.#panel.part.add("panel");
                this.#panel.append(document.createElement("slot"));
                this.#panel.onbeforetoggle = (event) => {
                    if (event.newState === "open") {
                        this.#position();
                        window.addEventListener("resize", this.#position);
                    } else window.removeEventListener("resize", this.#position);
                    if (this.#anchor) this.#anchor.ariaExpanded = String(event.newState === "open");
                };
                this.#panel.ontoggle = () => this.dispatchEvent(new Event("toggle"));
                this.attachShadow({ mode: "open" }).append(styles, this.#trigger, this.#panel);
            }

            #position = () => {
                const rect = (this.#anchor ?? this).getBoundingClientRect();
                const above = rect.top >= innerHeight - rect.bottom;
                const panel = this.#panel;
                panel.style.maxHeight = `${Math.max(0, (above ? rect.top : innerHeight - rect.bottom) - 14)}px`;
                panel.style.top = above ? "auto" : `${rect.bottom + 6}px`;
                panel.style.bottom = above ? `${innerHeight - rect.top + 6}px` : "auto";
                panel.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - parseFloat(getComputedStyle(panel).width) - 8))}px`;
            };

            #toggle = () => (this.open ? this.close() : this.show());

            #bind() {
                this.#anchor?.removeEventListener("click", this.#toggle);
                this.#anchor?.removeAttribute("aria-expanded");
                const button = this.#trigger.assignedElements()[0];
                this.#anchor =
                    this.isConnected && button instanceof HTMLButtonElement ? button : undefined;
                if (this.#anchor) {
                    this.#anchor.ariaExpanded = String(this.open);
                    this.#anchor.addEventListener("click", this.#toggle);
                }
            }

            connectedCallback() {
                this.#bind();
            }
            disconnectedCallback() {
                window.removeEventListener("resize", this.#position);
                this.#bind();
            }

            get open() {
                return this.#panel.matches(":popover-open");
            }
            show() {
                (this.#panel.showPopover as (options: { source?: HTMLElement }) => void)({
                    source: this.#anchor,
                });
            }
            close() {
                if (this.open) this.#panel.hidePopover();
            }
        },
    );
}

export function defineEditorButtons(scrollbars = fallbackScrollbars): void {
    defineSidebarPopover(scrollbars);
    if (customElements.get("dooc-editor-buttons")) return;
    customElements.define(
        "dooc-editor-buttons",
        class extends HTMLElement {
            readonly supportsChoices = true;
            #row = document.createElement("div");
            #panel = document.createElement("div");

            constructor() {
                super();
                const styles = document.createElement("style");
                styles.textContent = scrollbars + style;
                this.#row.className = "row";
                this.#panel.className = "options";
                this.#panel.popover = "auto";
                this.attachShadow({ mode: "open" }).append(styles, this.#row, this.#panel);
                this.#row.addEventListener(
                    "wheel",
                    (event) => {
                        if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY)
                            return;
                        const row = this.#row;
                        const before = row.scrollLeft;
                        const unit =
                            event.deltaMode === 1
                                ? 16
                                : event.deltaMode === 2
                                  ? row.clientWidth
                                  : 1;
                        row.scrollLeft += event.deltaY * unit;
                        if (row.scrollLeft !== before) event.preventDefault();
                    },
                    { passive: false },
                );
            }

            set buttons(value: readonly EditorButton[]) {
                for (const item of value) assertEditorButton(item);
                const choices = value.filter((item): item is ChoiceButton => !!item.choice);
                if (this.#panel.matches(":popover-open")) this.#panel.hidePopover();
                this.#panel.ontoggle = this.#panel.onbeforetoggle = null;
                this.#panel.replaceChildren();
                this.toggleAttribute("data-choices", !!choices.length);
                const buttons = value
                    .filter((item) => !item.choice)
                    .map((item) => {
                        const button = document.createElement("button");
                        button.type = "button";
                        button.title = button.ariaLabel = item.tooltip;
                        if (item.size === "1:inf") button.className = "fill";
                        else if (item.size) button.style.setProperty("--span", item.size.slice(2));
                        button.append(buttonIcon(item));
                        button.addEventListener("click", item.action);
                        return button;
                    });
                if (choices.length) buttons.unshift(choiceButton(choices, this.#panel));
                this.#row.replaceChildren(...buttons);
                this.#row.scrollLeft = 0;
                this.toggleAttribute("data-buttons", buttons.length > 0);
            }
        },
    );
}

/** Install host controls in the reader, editor and workspace chooser. */
export function mountEditorButtons(scrollbars = fallbackScrollbars): void {
    const element = document
        .getElementById("sidebar-content")
        ?.querySelector("dooc-editor-buttons");
    if (!element || element.dataset.connected) return;
    defineEditorButtons(scrollbars);
    element.dataset.connected = "true";
    const sync = () =>
        element.toggleAttribute("collapsed", document.body.classList.contains("sidebar-closed"));
    sync();
    new MutationObserver(sync).observe(document.body, {
        attributes: true,
        attributeFilter: ["class"],
    });

    if (window.parent === window) return;
    let active: MessagePort | undefined;
    window.addEventListener("message", (event) => {
        const port = event.ports[0];
        if (event.source !== window.parent || event.data?.type !== EDITOR_BUTTONS || !port) return;
        const views: unknown = event.data.buttons;
        if (!Array.isArray(views) || !views.every(isEditorButtonView)) {
            port.close();
            return;
        }
        active?.close();
        active = port;
        element.buttons = views.map((view, i) => ({
            ...view,
            action: () => port.postMessage(i),
            onOpen: () => port.postMessage({ open: i }),
        }));
        port.onmessage = ({ data }) => {
            if (active === port && data === "clear") {
                element.buttons = [];
                port.close();
                active = undefined;
            }
        };
    });
    // The readiness signal contains no workspace or button data.
    window.parent.postMessage(EDITOR_BUTTONS_READY, "*");
}
