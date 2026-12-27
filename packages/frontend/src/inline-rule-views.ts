import type { FileViewerConstructor, FileViewerElement } from "../../../plugins/src/index.js";
import { previewLoading } from "../../engine/src/core/file-view.js";
import { fileExtension } from "../../engine/src/core/files.js";
import { sourceButton, viewerIcon } from "../../engine/src/core/format-icons.js";
import { fenceFormat } from "../../engine/src/core/formats.js";
import { PREVIEWERS } from "../../engine/src/core/previewers.js";
import {
    type InlineChoice,
    inlineViews,
    viewerPreferences,
    type viewerRegistry,
    viewerTag,
} from "./file-viewer-registry.js";
import { t } from "./i18n.js";
import { projectInlineViews } from "./project-viewers.js";
import { selectInlineView } from "./published-viewer.js";

type Registry = ReturnType<typeof viewerRegistry>;
interface Offer {
    key: string;
    file: File;
    buttons: HTMLButtonElement[];
}

const offers = new WeakMap<Element, Offer>();
/** dooc looks only at the format. The viewer reads and validates the content itself. */
const matchingTag = async (registry: Registry, choice: InlineChoice, file: File) => {
    try {
        const tag = await viewerTag(registry, choice, false);
        const viewer = registry.target.customElements.get(tag) as FileViewerConstructor | undefined;
        if (viewer && (!viewer.matches || (await viewer.matches(file)) === true)) return tag;
    } catch {
        // A broken viewer must not prevent later matches or the ordinary preview.
        return;
    }
};

/** The bundled toggle and installed viewers share one open view per block. */
const closeView = (host: Element, tools: Element) => {
    host.querySelector(":scope > .inline-view")?.remove();
    host.querySelector(":scope > .inline-view-error")?.remove();
    selectInlineView(tools);
};

const candidatesFor = (host: Element, scope: string, format: string, ext = format) => {
    // Archive viewers open the whole package. Only the unpacked format has inline choices.
    if (/^(?:zip|7z|rar|tar|tgz|tbz2?|txz|gz|gzip|bz2?|xz|zst|br|kmz|lottie|usdz|3mf)$/i.test(ext))
        return [];
    const project = projectInlineViews(host, scope, ext);
    const installed = inlineViews(scope, format);
    return [
        ...project,
        ...installed.filter((item) => !project.some(({ name }) => item.name === name)),
    ];
};

/** Open the first match and keep the other matches available in the same toolbar. */
const offerRules = async (
    registry: Registry,
    candidates: InlineChoice[],
    host: Element,
    tools: Element,
    before: Element | null,
    file: File,
    source: string | undefined,
    format: string,
) => {
    const previous = offers.get(host);
    const api = tools.querySelector<HTMLButtonElement>('button[data-inline-rule="openapi"]');
    const key = JSON.stringify([
        file.name,
        source,
        format,
        !!api,
        candidates.map((view) => [view.name, view.release?.hash, view.label, view.icon]),
    ]);
    if (
        previous?.key === key &&
        (source !== undefined || previous.file === file) &&
        previous.buttons.every((button) => tools.contains(button))
    )
        return;
    const offer: Offer = { key, file, buttons: [] };
    offers.set(host, offer);
    if (previous) {
        closeView(host, tools);
        for (const button of previous.buttons) button.remove();
    }
    const current = () => offers.get(host) === offer && host.isConnected && tools.isConnected;
    const alternate = host.getAttribute("data-json-viewer");
    const pending =
        alternate && candidates.some((choice) => !choice.release && choice.name === alternate)
            ? document.createElement("div")
            : undefined;
    if (pending) {
        pending.className = "inline-view";
        pending.innerHTML = previewLoading("inline");
        host.append(pending);
    }
    // A lower priority check can finish first, but cannot win or delay a higher priority match.
    const results = candidates.map((choice) => matchingTag(registry, choice, file));
    let selected = false;
    for (const [index, choice] of candidates.entries()) {
        const tag = await results[index];
        if (!current()) {
            pending?.remove();
            if (offers.get(host) === offer) offers.delete(host);
            return;
        }
        if (!tag) continue;
        const { name: id, label, icon: image } = choice;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "inline-rule inline-rule-label";
        button.dataset.inlineRule = id;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", "false");
        if (image?.startsWith("data:image/svg+xml;base64,")) {
            const icon = document.createElement("span");
            icon.className = "inline-rule-icon";
            icon.style.setProperty("--inline-rule-icon", `url("${image}")`);
            button.append(icon);
        } else if (!choice.release) button.innerHTML = viewerIcon(id);
        const text = document.createElement("span");
        text.textContent = label;
        button.append(text);
        const toggle = (automatic: boolean) => {
            const active = button.getAttribute("aria-pressed") === "true";
            closeView(host, tools);
            if (active) return true;
            if (!automatic && host.classList.contains("collapsed"))
                host.querySelector<HTMLButtonElement>(".codefold")?.click();
            const view = document.createElement("div");
            view.className = "inline-view";
            try {
                const element = document.createElement(tag) as FileViewerElement;
                element.file = file;
                view.append(element);
                host.append(view);
                selectInlineView(tools, button);
                return true;
            } catch {
                if (automatic) return false;
                const status = document.createElement("p");
                status.className = "inline-view-error";
                status.setAttribute("role", "status");
                status.textContent = t("Could not load this view. Try again.");
                host.append(status);
                return false;
            }
        };
        button.onclick = (event) => {
            event.stopPropagation();
            selected = true;
            toggle(false);
        };
        tools.insertBefore(button, api ?? (before?.parentElement === tools ? before : null));
        if (!tools.querySelector(":scope > .inline-source")) {
            button.insertAdjacentHTML("beforebegin", sourceButton(format));
            offer.buttons.push(button.previousElementSibling as HTMLButtonElement);
        }
        offer.buttons.push(button);
        if (!selected && api?.getAttribute("aria-pressed") !== "true") selected = toggle(true);
    }
    pending?.remove();
    if (!selected && api) {
        const open = () => {
            if (current() && api.getAttribute("aria-pressed") !== "true")
                api.dispatchEvent(new Event("dooc:inline-default", { bubbles: true }));
        };
        if (document.readyState === "loading")
            document.addEventListener("DOMContentLoaded", open, { once: true });
        else open();
    }
};

const offerCode = (registry: Registry, scope: string, block: HTMLElement) => {
    if (block.closest(".inline-view")) return;
    const head = block.querySelector(":scope > .codeblk-head");
    const code = block.querySelector(":scope > pre > code");
    if (!head || !code) return;
    const name = head.querySelector(".codeblk-filename")?.textContent;
    const format = (name ? fileExtension(name) : (block.dataset.lang ?? "text"))
        .toLowerCase()
        .replace(/^\./, "");
    const candidates = candidatesFor(block, scope, format, name ? format : fenceFormat(format));
    const alternate = block.dataset.jsonViewer;
    if (
        alternate &&
        !block.closest("[data-minimum]") &&
        !candidates.some((item) => item.name === alternate) &&
        !viewerPreferences(scope).disabled.includes(alternate)
    ) {
        const view = PREVIEWERS.find((item) => item.id === alternate);
        if (view && (view.id === "map" || view.id === "lottie"))
            candidates.push({ name: view.id, label: view.label });
    }
    if (!offers.has(block) && !candidates.length && !head.querySelector(".inline-rule")) return;
    const source = code.textContent ?? "";
    void offerRules(
        registry,
        candidates,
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
    if (!host || !tools || slot.closest(".inline-view")) return;
    const format = fileExtension(slot.dataset.file ?? "");
    // The code component builds its own header asynchronously after connecting.
    const candidates = slot.querySelector(
        ":scope > dooc-viewer-code, :scope > * > .codeblk, :scope > .codeblk",
    )
        ? []
        : candidatesFor(slot, scope, format);
    if (!candidates.length) {
        const previous = offers.get(host);
        if (previous) {
            offers.delete(host);
            closeView(host, tools);
            for (const button of previous.buttons) button.remove();
        }
        return;
    }
    const data = await file();
    if (current())
        await offerRules(
            registry,
            candidates,
            host,
            tools,
            tools.querySelector(":scope > :not(.inline-rule)"),
            data,
            undefined,
            format,
        );
};

export const mountInlineRules = (registry: Registry, scopeOf: (element: Element) => string) => {
    let scheduled = false;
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
    new MutationObserver(schedule).observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
    });
    document.addEventListener("dooc:file-viewers", schedule);
    document.addEventListener("dooc:workspace-changed", schedule);
    schedule();
};
