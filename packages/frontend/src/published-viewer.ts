import type { FileViewerConstructor, FileViewerElement } from "../../../plugins/src/index.js";
import type { PreviewerId } from "../../engine/src/core/previewers.js";

// Serialized with the published controls. The selected viewer owns its teardown.
export function selectInlineView(tools: Element, active?: HTMLButtonElement) {
    const source = tools.querySelector<HTMLButtonElement>(":scope > .inline-source");
    if (source) {
        source.setAttribute("aria-pressed", String(!active));
        source.onclick = () => {
            if (active) active.click();
            else if (tools.parentElement?.classList.contains("collapsed"))
                tools.querySelector<HTMLButtonElement>(".codefold")?.click();
        };
    }
    for (const button of tools.querySelectorAll(":scope > .inline-rule")) {
        button.setAttribute("aria-pressed", String(active === button));
        button.removeAttribute("aria-busy");
    }
}

// Published pages may be inserted after the script runs, including during offline navigation.
function openPublishedInline(name: string) {
    const selector = `button[data-inline-rule="${name}"]`;
    const seen = new WeakSet<Element>();
    const open = (button: Element) => {
        if (seen.has(button) || button.closest(".inline-view")) return;
        seen.add(button);
        button.dispatchEvent(new Event("dooc:inline-default", { bubbles: true }));
    };
    const scan = (root: Element) => {
        if (root.matches(selector)) open(root);
        for (const button of root.querySelectorAll(selector)) open(button);
    };
    new MutationObserver((changes) => {
        for (const change of changes)
            for (const node of change.addedNodes)
                if (node instanceof Element && node.isConnected) scan(node);
    }).observe(document.documentElement, { childList: true, subtree: true });
    scan(document.documentElement);
}

export const publishedInlineScript = (name: string) =>
    `(${openPublishedInline.toString()})(${JSON.stringify(name)});`;

// Serialized into a self-contained ES module. Only the trusted, bundled class is executable.
function installPublishedViewer(
    name: string,
    Viewer: FileViewerConstructor,
    select: typeof selectInlineView,
) {
    const tag = `dooc-viewer-${name}`;
    customElements.define(tag, Viewer);
    const view = (file: File) => {
        const el = document.createElement(tag) as FileViewerElement;
        el.file = file;
        return el;
    };
    customElements.define(
        `dooc-published-${name}`,
        class extends HTMLElement {
            connectedCallback() {
                if (this.firstElementChild?.localName === tag) return;
                const data = atob(this.dataset.bytes ?? "");
                const bytes = Uint8Array.from(data, (ch) => ch.charCodeAt(0));
                this.replaceChildren(view(new File([bytes], this.dataset.name ?? "file")));
            }
        },
    );
    if (name !== "map" && name !== "lottie") return;
    const toggle = async (event: Event) => {
        if (!(event.target instanceof Element)) return;
        const button = event.target.closest<HTMLButtonElement>(
            `button[data-inline-rule="${name}"]`,
        );
        const tools = button?.parentElement;
        const block = button?.closest(".codeblk");
        const source = block?.querySelector(":scope > pre > code");
        if (!button || !tools || !block || !source) return;
        const active = button.getAttribute("aria-pressed") === "true";
        block.querySelector(":scope > .inline-view")?.remove();
        select(tools, active ? undefined : button);
        if (event.type === "click" && block.classList.contains("collapsed"))
            block.querySelector<HTMLButtonElement>(".codefold")?.click();
        if (active) return;
        const container = document.createElement("div");
        container.className = "inline-view";
        const filename = block.querySelector(".codeblk-filename")?.textContent || "inline.json";
        const file = new File([source.textContent ?? ""], filename);
        if (event.type === "dooc:inline-default" && Viewer.matches) {
            const matches = await Promise.resolve()
                .then(() => Viewer.matches?.(file))
                .catch(() => false);
            if (button.getAttribute("aria-pressed") !== "true" || !button.isConnected) return;
            if (!matches) {
                select(tools);
                tools.querySelector(".inline-source")?.remove();
                button.remove();
                return;
            }
        }
        container.append(view(file));
        block.append(container);
    };
    document.addEventListener("click", toggle);
    document.addEventListener("dooc:inline-default", toggle);
}

export function publishedViewerModule(name: PreviewerId, bundle: string) {
    return (
        bundle +
        "\nvar __name = f => f;\n(" +
        installPublishedViewer.toString() +
        ")(" +
        JSON.stringify(name) +
        ", DoocViewer.default," +
        selectInlineView.toString() +
        ");" +
        (name === "map" || name === "lottie" ? publishedInlineScript(name) : "")
    );
}
