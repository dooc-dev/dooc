import { strToU8, Zip, ZipDeflate } from "fflate";
import {
    type DownloadContent,
    type DownloadPage,
    type DownloadSelection,
    downloadManifest,
    downloadSelection,
} from "../../engine/src/core/download-selection.js";
import { escapeHtml } from "../../engine/src/core/html.js";
import { workspaceFetch } from "../../workspace/src/connection.js";
import { selectedDocumentHtml } from "./document-download-html.js";
import { filesIcon } from "./file-icons.js";
import { prepareDocumentHtml } from "./resource-download.js";

const HTML5_BADGE =
    '<svg viewBox="0 0 512 512" width="16" height="16" fill="currentColor" aria-hidden="true"><metadata>Monochrome adaptation of the HTML5 Logo by W3C (https://www.w3.org/html/logo/), CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/).</metadata><path fill-rule="evenodd" d="M71 460 30 0h451l-41 460-185 52zM114 94h283l-5 56H176l5 58h206l-16 174-116 32-116-32-7-89h56l4 45 63 17 63-17 7-73H129z"/></svg>';

const labels: Record<string, string> = JSON.parse(
    document.getElementById("document-download-tree")?.dataset.labels ?? "{}",
);
const t = (key: string): string =>
    (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(key) ??
    labels[key] ??
    key;

const decode = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

async function selectionZip(
    content: DownloadContent,
    selection: DownloadSelection,
    signal: AbortSignal,
) {
    const chunks: BlobPart[] = [];
    const zip = new Zip((error, data) => {
        if (error) throw error;
        chunks.push(new Uint8Array(data));
    });
    // A multiple of four keeps each base64 slice independently decodable.
    const chunkSize = 128 * 1024;
    let lastYield = performance.now();
    for (const path of selection.files) {
        if (path === "dooc.yaml") continue;
        const file = new ZipDeflate(path);
        zip.add(file);
        const base64 = content.files[path] as string;
        for (let i = 0; i < base64.length || i === 0; i += chunkSize) {
            file.push(decode(base64.slice(i, i + chunkSize)), i + chunkSize >= base64.length);
            if (performance.now() - lastYield >= 12) {
                await new Promise((resolve) => setTimeout(resolve, 0));
                signal.throwIfAborted();
                lastYield = performance.now();
            }
        }
    }
    const manifest = new ZipDeflate("dooc.yaml");
    zip.add(manifest);
    manifest.push(strToU8(downloadManifest(content, selection)), true);
    zip.end();
    return new Blob(chunks, { type: "application/zip" });
}

const save = (blob: Blob, filename: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
};

async function publishedContent(
    packed: HTMLElement,
    selected: Set<string>,
    withReader: boolean,
    json: <T>(url: string) => Promise<T>,
): Promise<DownloadContent> {
    if (!packed.dataset.src) return JSON.parse(packed.textContent ?? "{}");
    const index = await json<
        Omit<DownloadContent, "parts"> & { parts: Record<string, string>; readerShellSrc?: string }
    >(packed.dataset.src);
    const content: DownloadContent = {
        ...index,
        parts: Object.create(null),
        files: Object.create(null),
    };
    const ids = new Set(selected);
    const files = new Set<string>();
    for (const id of ids) {
        const part = await json<DownloadContent["parts"][string]>(index.parts[id] as string);
        content.parts[id] = part;
        for (const file of part.files) files.add(file);
        for (const ref of part.references) ids.add(ref);
    }
    await Promise.all([
        ...[...files].map(async (file) => {
            content.files[file] = await json<string>(index.files[file] as string);
        }),
        withReader &&
            index.readerShellSrc &&
            json<string>(index.readerShellSrc).then((html) => {
                content.readerShell = html;
            }),
    ]);
    return content;
}

function placeDownloadCard(card: HTMLDialogElement, trigger: HTMLElement, signal: AbortSignal) {
    const place = (x: number, y: number) => {
        const rect = card.getBoundingClientRect();
        card.style.left = `${Math.max(8, Math.min(x, innerWidth - rect.width - 8))}px`;
        card.style.top = `${Math.max(8, Math.min(y, innerHeight - rect.height - 8))}px`;
    };
    const anchor = trigger.getBoundingClientRect();
    const below = anchor.bottom + 6;
    const above = anchor.top - card.offsetHeight - 6;
    place(anchor.left, below + card.offsetHeight > innerHeight && above >= 8 ? above : below);
    window.addEventListener(
        "resize",
        () => {
            const rect = card.getBoundingClientRect();
            place(rect.left, rect.top);
        },
        { signal },
    );
    for (const handle of card.querySelectorAll<HTMLElement>("[data-move], [data-resize]")) {
        const resize = handle.hasAttribute("data-resize");
        const adjust = (rect: DOMRect, dx: number, dy: number) => {
            if (resize) {
                card.style.width = `${Math.max(0, Math.min(innerWidth - rect.left - 8, rect.width + dx))}px`;
                card.style.height = `${Math.max(0, Math.min(innerHeight - rect.top - 8, rect.height + dy))}px`;
            } else place(rect.left + dx, rect.top + dy);
        };
        let drag: { id: number; rect: DOMRect; x: number; y: number } | undefined;
        handle.onpointerdown = (event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.preventDefault();
            handle.focus({ preventScroll: true });
            drag = {
                id: event.pointerId,
                rect: card.getBoundingClientRect(),
                x: event.clientX,
                y: event.clientY,
            };
            handle.setPointerCapture(event.pointerId);
        };
        handle.onpointermove = (event) => {
            if (event.pointerId === drag?.id)
                adjust(drag.rect, event.clientX - drag.x, event.clientY - drag.y);
        };
        handle.onlostpointercapture = () => {
            drag = undefined;
        };
        handle.onkeydown = (event) => {
            if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            const step = event.shiftKey ? 40 : 10;
            adjust(
                card.getBoundingClientRect(),
                (Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft")) * step,
                (Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp")) * step,
            );
        };
    }
}

let openCard: { trigger: HTMLElement; close: (restoreFocus?: boolean) => void } | undefined;

async function openDownload(trigger: HTMLElement) {
    if (openCard) {
        const same = openCard.trigger === trigger;
        openCard.close(false);
        if (same) return;
    }
    const pane = trigger.closest<HTMLElement>(".preview-pane");
    const origin = pane ?? trigger.closest("main") ?? trigger;
    const article = origin.querySelector<HTMLElement>("article");
    const workspace =
        trigger.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ??
        globalThis.__doocConnections?.active;
    const language = pane?.dataset.language ?? document.body.dataset.contentLanguage;
    const current = trigger.dataset.downloadPage ?? "";
    const treeData = document.getElementById("document-download-tree");
    const packed = document.getElementById("document-download-content");
    const controller = new AbortController();
    const json = async <T>(url: string, ids?: string[], format?: string): Promise<T> => {
        const response = await workspaceFetch(
            url,
            {
                method: ids ? "POST" : "GET",
                headers: {
                    ...(language ? { "x-docs-language": language } : {}),
                    ...(ids ? { "content-type": "application/json" } : {}),
                },
                body: ids && JSON.stringify({ pages: ids, format }),
                signal: controller.signal,
            },
            workspace,
        );
        if (!response.ok) throw new Error(t("Download failed. Retry."));
        return response.json();
    };
    const dialog = document.createElement("dialog");
    dialog.className = "app-dialog document-download";
    dialog.setAttribute("aria-label", t("Download document"));
    dialog.id = "document-download-card";
    dialog.innerHTML = `<header data-move tabindex="0" title="${t("Move download card")}"><h2>${t("Download document")}</h2></header>
<div class="removal-scroll"><div class="removal-row removal-all"><label><input type="checkbox" data-all disabled><span>${t("Select all")}</span></label></div><ul class="removal-tree"></ul></div>
<div role="status"></div>
<div class="dialog-actions"><button type="button" data-cancel>${t("Cancel")}</button>
<button type="button" data-format="html" aria-label="HTML" title="HTML (.html)" disabled>${HTML5_BADGE}</button>
<button type="button" data-format="zip" aria-label="dooc ZIP" title="dooc ZIP (.zip)" disabled>${filesIcon("archive")}</button></div>
<button type="button" data-resize aria-label="${t("Resize download card")}" title="${t("Resize download card")}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 13 10-10m-5 10 5-5"/></svg></button>`;
    const all = dialog.querySelector("[data-all]") as HTMLInputElement;
    const footer = dialog.querySelector(".dialog-actions") as HTMLElement;
    const actions = footer.querySelectorAll<HTMLButtonElement>("button[data-format]");
    const status = dialog.querySelector('[role="status"]') as HTMLElement;
    const close = (restoreFocus = dialog.contains(document.activeElement)) => {
        controller.abort();
        dialog.close();
        dialog.remove();
        openCard = undefined;
        trigger.setAttribute("aria-expanded", "false");
        trigger.removeAttribute("aria-controls");
        if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
    openCard = { trigger, close };
    dialog.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        close();
    });
    dialog.querySelector("[data-cancel]")?.addEventListener("click", () => close());
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", dialog.id);
    document.body.append(dialog);
    dialog.show();
    placeDownloadCard(dialog, trigger, controller.signal);
    status.textContent = t("Loading…");
    try {
        const pages: DownloadPage[] = treeData
            ? JSON.parse(treeData.textContent ?? "[]")
            : await json("/api/download/tree");
        if (controller.signal.aborted) return;
        const children = new Map<string | undefined, DownloadPage[]>();
        const selected = new Set<string>();
        for (const page of pages) {
            const siblings = children.get(page.parent) ?? [];
            siblings.push(page);
            children.set(page.parent, siblings);
            if (page.id === current || (page.parent && selected.has(page.parent)))
                selected.add(page.id);
        }
        const rows = (parent?: string, depth = 0): string =>
            (children.get(parent) ?? [])
                .map((page) => {
                    const nested = children.has(page.id)
                        ? `<ul class="nav-tree" style="--removal-depth:${depth + 1}">${rows(page.id, depth + 1)}</ul>`
                        : "";
                    return `<li class="nav-item"><div class="nav-row removal-row"><label title="${escapeHtml(page.path)}"><input type="checkbox" value="${escapeHtml(page.id)}" data-select><span>${escapeHtml(page.title)}</span></label></div>${nested}</li>`;
                })
                .join("");
        const tree = dialog.querySelector(".removal-tree") as HTMLElement;
        tree.innerHTML = rows();
        const inputs = [...tree.querySelectorAll<HTMLInputElement>("input")];
        const update = () => {
            const counts = new Map<string, { total: number; checked: number }>();
            for (let i = pages.length - 1; i >= 0; --i) {
                const page = pages[i] as DownloadPage;
                const input = inputs[i] as HTMLInputElement;
                const count = counts.get(page.id) ?? { total: 0, checked: 0 };
                ++count.total;
                count.checked += Number(selected.has(page.id));
                input.checked = count.checked === count.total;
                input.indeterminate = count.checked > 0 && !input.checked;
                if (page.parent) {
                    const parent = counts.get(page.parent) ?? { total: 0, checked: 0 };
                    parent.total += count.total;
                    parent.checked += count.checked;
                    counts.set(page.parent, parent);
                }
            }
            all.disabled = !pages.length;
            all.checked = !!pages.length && selected.size === pages.length;
            all.indeterminate = selected.size > 0 && !all.checked;
            for (const action of actions) action.disabled = !selected.size;
        };
        dialog.addEventListener("change", (event) => {
            const input = event.target;
            if (!(input instanceof HTMLInputElement)) return;
            for (const node of input.closest("li")?.querySelectorAll<HTMLInputElement>("input") ??
                inputs)
                if (input.checked) selected.add(node.value);
                else selected.delete(node.value);
            update();
        });
        status.textContent = "";
        update();
        footer.addEventListener("click", async (event) => {
            const action =
                event.target instanceof Element &&
                event.target.closest<HTMLButtonElement>("button[data-format]");
            if (!action || action.disabled || action.ariaBusy === "true") return;
            const ids = new Set(selected);
            const choice = action.dataset.format;
            action.ariaBusy = "true";
            action.ariaDisabled = "true";
            delete action.dataset.failed;
            if (!footer.querySelector("[data-failed]")) status.textContent = "";
            try {
                // Let the busy icon paint before parsing or rendering an embedded publication.
                if (!document.hidden)
                    await new Promise<void>((resolve) => {
                        const painted = () => {
                            document.removeEventListener("visibilitychange", painted);
                            resolve();
                        };
                        document.addEventListener("visibilitychange", painted, { once: true });
                        requestAnimationFrame(() => setTimeout(painted, 0));
                    });
                controller.signal.throwIfAborted();
                const content = packed
                    ? await publishedContent(packed, ids, choice === "html" && ids.size > 1, json)
                    : await json<DownloadContent>("/api/download/selection", [...ids], choice);
                if (controller.signal.aborted) return;
                const selection = downloadSelection(content, ids);
                const blob =
                    choice === "zip"
                        ? await selectionZip(content, selection, controller.signal)
                        : await prepareDocumentHtml(
                              trigger.isConnected ? trigger : origin,
                              await selectedDocumentHtml(
                                  content,
                                  selection,
                                  current,
                                  controller.signal,
                              ),
                              content.fonts,
                              article,
                          );
                if (controller.signal.aborted) return;
                save(blob, `${selection.basename}.${choice}`);
            } catch {
                if (!controller.signal.aborted) {
                    action.dataset.failed = "";
                    status.textContent = t("Download failed. Retry.");
                }
            } finally {
                action.removeAttribute("aria-busy");
                action.removeAttribute("aria-disabled");
            }
        });
    } catch {
        if (!controller.signal.aborted) status.textContent = t("Download failed. Retry.");
    }
}

document.addEventListener("click", (event) => {
    const trigger =
        event.target instanceof Element &&
        event.target.closest<HTMLElement>("[data-download-page]");
    if (trigger) void openDownload(trigger);
});
