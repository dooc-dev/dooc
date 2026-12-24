import type { FileViewerConstructor, FileViewerElement } from "../../../plugins/src/index.js";
import { fileExtension } from "../../engine/src/core/files.js";
import { inlineViews, type viewerRegistry, viewerTag } from "./file-viewer-registry.js";
import { t } from "./i18n.js";

type Registry = ReturnType<typeof viewerRegistry>;
interface Offer {
    key: string;
    file: File;
    buttons: HTMLButtonElement[];
    open?: { id: string; view: HTMLElement };
}

const offers = new WeakMap<Element, Offer>();
/** dooc looks only at the format. The viewer reads and validates the content itself. */
const accepts = async (registry: Registry, name: string, file: File) => {
    try {
        const tag = await viewerTag(registry, name, false);
        const viewer = registry.target.customElements.get(tag) as FileViewerConstructor | undefined;
        return !!viewer && (!viewer.matches || (await viewer.matches(file)) === true);
    } catch {
        return false;
    }
};

/** The bundled toggle and installed viewers share one open view per block. */
const closeView = (host: Element, tools: Element) => {
    host.querySelector(":scope > .inline-view")?.remove();
    host.querySelector(":scope > .inline-view-error")?.remove();
    for (const button of tools.querySelectorAll(".inline-rule")) {
        button.setAttribute("aria-pressed", "false");
        button.removeAttribute("aria-busy");
    }
};

/** Add toggles for the installed viewers accepting this source, leaving the format viewer in place. */
const offerRules = async (
    registry: Registry,
    scope: string,
    host: Element,
    tools: Element,
    before: Element | null,
    file: File,
    source: string,
    format: string,
) => {
    const previous = offers.get(host);
    const candidates = inlineViews(scope, format);
    const key = JSON.stringify([source, format, candidates.map((view) => view.hash)]);
    if (previous?.key === key && previous.buttons.every((button) => tools.contains(button))) return;
    // The previous toggles and open view stay usable until the new source has been tested.
    const offer: Offer = { key, file, buttons: previous?.buttons ?? [], open: previous?.open };
    offers.set(host, offer);
    const accepted = await Promise.all(candidates.map(({ name }) => accepts(registry, name, file)));
    if (offers.get(host) !== offer) return;
    const reopen = offer.open?.view.isConnected ? offer.open.id : undefined;
    if (reopen) closeView(host, tools);
    for (const button of offer.buttons) button.remove();
    offer.buttons = [];
    offer.open = undefined;
    for (const { name: id, label, icon: image } of candidates.filter((_, i) => accepted[i])) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "inline-rule";
        button.dataset.inlineRule = id;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", "false");
        const icon = document.createElement("span");
        icon.className = "inline-rule-icon";
        icon.style.setProperty("--inline-rule-icon", `url("${image}")`);
        button.append(icon);
        const toggle = async () => {
            const active = offer.open?.id === id && offer.open.view.isConnected;
            closeView(host, tools);
            offer.open = undefined;
            if (active) return;
            if (host.classList.contains("collapsed"))
                host.querySelector<HTMLButtonElement>(".codefold")?.click();
            const view = document.createElement("div");
            view.className = "inline-view";
            view.hidden = true;
            host.append(view);
            offer.open = { id, view };
            button.setAttribute("aria-pressed", "true");
            button.setAttribute("aria-busy", "true");
            try {
                const tag = await viewerTag(registry, id, false);
                if (!view.isConnected) return;
                const element = document.createElement(tag) as FileViewerElement;
                element.file = file;
                view.append(element);
                view.hidden = false;
                button.removeAttribute("aria-busy");
            } catch {
                if (!view.isConnected) return;
                closeView(host, tools);
                const status = document.createElement("p");
                status.className = "inline-view-error";
                status.setAttribute("role", "status");
                status.textContent = t("Could not load this view. Try again.");
                host.append(status);
            }
        };
        button.onclick = (event) => {
            event.stopPropagation();
            void toggle();
        };
        tools.insertBefore(button, before);
        offer.buttons.push(button);
        if (id === reopen) void toggle();
    }
};

const offerCode = (registry: Registry, scope: string, block: HTMLElement) => {
    const head = block.querySelector(":scope > .codeblk-head");
    const code = block.querySelector(":scope > pre > code");
    if (!head || !code) return;
    const name = head.querySelector(".codeblk-filename")?.textContent;
    const format = (name ? fileExtension(name) : (block.dataset.lang ?? "text"))
        .toLowerCase()
        .replace(/^\./, "");
    if (!offers.has(block) && !inlineViews(scope, format).length) return;
    const source = code.textContent ?? "";
    void offerRules(
        registry,
        scope,
        block,
        head,
        head.querySelector(":scope > .resource-expand"),
        new File([source], name || `inline.${format}`),
        source,
        format,
    );
};

/** Preview of a non-code file: its toggles live in the surrounding corner tools. */
export const offerFileRules = async (
    registry: Registry,
    scope: string,
    slot: HTMLElement,
    file: () => Promise<File>,
    current: () => boolean,
) => {
    const host = slot.parentElement;
    const tools = host?.querySelector(":scope > .resource-download-tools");
    if (!host || !tools || slot.querySelector(":scope > * > .codeblk, :scope > .codeblk")) return;
    const format = fileExtension(slot.dataset.file ?? "");
    if (!offers.has(host) && !inlineViews(scope, format).length) return;
    const data = await file();
    const source = await data.text();
    if (current())
        await offerRules(
            registry,
            scope,
            host,
            tools,
            tools.firstElementChild,
            data,
            source,
            format,
        );
};

export const mountInlineRules = (registry: Registry, scopeOf: (element: Element) => string) => {
    let scheduled = false;
    let offered = false;
    const refresh = () => {
        scheduled = false;
        for (const block of document.querySelectorAll<HTMLElement>(".codeblk")) {
            offerCode(registry, scopeOf(block), block);
        }
    };
    const schedule = () => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(refresh);
    };
    // Reading every code block is only worthwhile once a viewer adds an inline view.
    new MutationObserver(() => {
        if (offered) schedule();
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    document.addEventListener("dooc:file-viewers", () => {
        offered = true;
        schedule();
    });
    document.addEventListener("dooc:workspace-changed", schedule);
};
