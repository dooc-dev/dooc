export const EDITOR_BUTTONS = "dooc:editor-buttons";
export const EDITOR_BUTTONS_READY = "dooc:editor-buttons-ready";

export interface EditorButton {
    icon: string;
    tooltip: string;
    size?: `1:${number}` | "1:inf";
    action: () => void;
}

type EditorButtonView = Omit<EditorButton, "action">;

function isEditorButtonView(value: unknown): value is EditorButtonView {
    if (!value || typeof value !== "object") return false;
    const { icon, tooltip, size } = value as Partial<EditorButtonView>;
    return (
        typeof icon === "string" &&
        /<svg[\s/>]/i.test(icon) &&
        typeof tooltip === "string" &&
        !!tooltip.trim() &&
        (size === undefined ||
            size === "1:inf" ||
            (typeof size === "string" &&
                /^1:[1-9]\d*$/.test(size) &&
                Number.isSafeInteger(Number(size.slice(2)))))
    );
}

export function assertEditorButton(button: EditorButton): void {
    if (!isEditorButtonView(button) || typeof button.action !== "function")
        throw new TypeError("Expected an SVG icon, tooltip, action and valid button size");
}

declare global {
    interface HTMLElementTagNameMap {
        "dooc-editor-buttons": HTMLElement & { set buttons(value: readonly EditorButton[]) };
    }
}

const style = `
:host { --cell: 36px; display: block; height: var(--cell); min-width: 0; }
:host([hidden]), :host(:not([data-buttons])) { display: none; }
.row { display: flex; width: 100%; height: var(--cell); overflow: auto hidden; scrollbar-width: none;
  overscroll-behavior-x: contain; border-radius: 6px; background: var(--c-bg1, Canvas);
  outline: 1px solid var(--c-line, GrayText); outline-offset: -1px; }
button { box-sizing: border-box; display: grid; place-items: center; flex: 0 0 calc(var(--span, 1) * var(--cell));
  min-width: var(--cell); height: var(--cell); margin: 0; padding: 0 5px; border: 0;
  border-radius: 5px; background: transparent; color: var(--c-fg-muted, ButtonText); cursor: pointer; }
button.fill { flex: 1 0 var(--cell); }
button:hover, button:focus-visible { background: var(--c-raised, ButtonFace); }
button:focus-visible { outline: 2px solid var(--c-accent, Highlight); outline-offset: -3px; }
img { display: block; height: 18px; max-width: 100%; object-fit: contain; pointer-events: none; }
:host([collapsed]) .row { position: fixed; width: var(--cell); transition: width var(--sidebar-motion, 200ms ease-out); }
:host([collapsed]) .row:is(:hover, :has(:focus-visible)) {
  width: min(var(--editor-buttons-width, 244px), calc(100vw - 16px)); }
:host([collapsed]) .row:not(:hover, :has(:focus-visible)) { overflow: clip; }
:host([collapsed]) .row:not(:hover, :has(:focus-visible)) button:first-child { flex: 0 0 var(--cell); }
@media (prefers-reduced-motion: reduce) { :host([collapsed]) .row { transition: none; } }
`;

export function defineEditorButtons(): void {
    if (customElements.get("dooc-editor-buttons")) return;
    customElements.define(
        "dooc-editor-buttons",
        class extends HTMLElement {
            #row = document.createElement("div");

            constructor() {
                super();
                const styles = document.createElement("style");
                styles.textContent = style;
                this.#row.className = "row";
                this.attachShadow({ mode: "open" }).append(styles, this.#row);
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
                const buttons = value.map((item) => {
                    assertEditorButton(item);
                    const button = document.createElement("button");
                    button.type = "button";
                    button.title = button.ariaLabel = item.tooltip;
                    if (item.size === "1:inf") button.className = "fill";
                    else if (item.size) button.style.setProperty("--span", item.size.slice(2));
                    const icon = document.createElement("img");
                    icon.alt = "";
                    const svg = item.icon.replace(
                        /<svg\b(?![^>]*\sxmlns\s*=)/i,
                        '<svg xmlns="http://www.w3.org/2000/svg"',
                    );
                    icon.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
                    button.append(icon);
                    button.addEventListener("click", item.action);
                    return button;
                });
                this.#row.replaceChildren(...buttons);
                this.#row.scrollLeft = 0;
                this.toggleAttribute("data-buttons", buttons.length > 0);
            }
        },
    );
}

/** Install the component only in an editor shell, including its workspace chooser. */
export function mountEditorButtons(): void {
    const element = document
        .getElementById("sidebar-content")
        ?.querySelector("dooc-editor-buttons");
    if (!element) return;
    defineEditorButtons();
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
        element.buttons = views.map((view, i) => ({ ...view, action: () => port.postMessage(i) }));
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
