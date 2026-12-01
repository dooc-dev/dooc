import { CHECK_ICON } from "../../engine/src/core/icons.js";
import type { HmrBridge } from "../../server/src/hmr.js";
import {
    workspaceConnection,
    workspaceFetch,
    workspaceId,
} from "../../workspace/src/connection.js";
import { showNotice } from "./edit-dialog.js";
import {
    droppedFiles,
    type FileItem,
    hasFileItems,
    itemName,
    placeFiles,
} from "./file-placement.js";
import { t } from "./i18n.js";
import { chooseProjectIcon, resolveProjectIcon } from "./icon-picker.js";

export const mountFileUpload = (): void => {
    const nav = document.getElementById("nav-groups");
    if (!nav) return;
    let busy = false;
    let state = "";
    let count = 0;
    let total = 0;
    let error = "";
    let depth = 0;
    const pending = new Set<string>();
    const refresh = () => document.dispatchEvent(new Event("docs:files-changed"));
    const owner = window as Window & { __docsHmr?: HmrBridge };
    owner.__docsHmr ??= { setDirty: () => {} };
    const bridge = owner.__docsHmr;
    const previous = bridge.onContent;
    const onContent = (files: string[]) => {
        if (previous) previous(files);
        else {
            if (document.getElementById("files-manager")) refresh();
            document.dispatchEvent(new CustomEvent("docs:external-files", { detail: files }));
            void (
                window as Window & { __docsRefreshSidebar?: () => Promise<void> }
            ).__docsRefreshSidebar?.();
        }
    };
    bridge.onContent = (files) => {
        if (busy) for (const file of files) pending.add(file);
        else onContent(files);
    };
    const sync = () => {
        const card = document.getElementById("nav-files");
        const status = card?.querySelector<HTMLElement>(".files-upload-status");
        if (!card || !status) return;
        card.setAttribute("aria-busy", String(busy));
        status.dataset.state = state;
        const label =
            state === "loading"
                ? t("Uploading {count}/{total}", { count, total })
                : error || t(state === "done" ? "Files uploaded" : "Upload files");
        status.title = state ? label : "";
        status.setAttribute("aria-label", state ? label : "");
        if (state === "done") status.innerHTML = CHECK_ICON;
        else status.textContent = state === "loading" ? `${count}/${total}` : error ? "!" : "";
    };
    new MutationObserver(sync).observe(nav, { childList: true });
    document.addEventListener("docs:ui-language", sync);
    const clearDrag = () => {
        depth = 0;
        document.body.classList.remove("files-dragging", "files-over", "files-plugin-drag");
    };
    const writable = (id: string) =>
        document.body.dataset.versionReadOnly !== "true" && !workspaceConnection(id)?.readOnly;
    const run = async (work: () => Promise<void>) => {
        if (busy) return;
        busy = true;
        state = "";
        error = "";
        sync();
        try {
            await work();
        } catch (cause) {
            error = cause instanceof Error ? cause.message : String(cause);
            state = "error";
            await showNotice(error);
        } finally {
            busy = false;
            sync();
            if (pending.size) onContent([...pending]);
            else refresh();
            pending.clear();
        }
    };
    const post = async (url: string, body: Record<string, unknown>, id: string) => {
        const response = await workspaceFetch(
            url,
            {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
            },
            id,
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? String(response.status));
        return data;
    };
    const iconSlot = ".nav-doc-icon, #site-icon-slot";
    const saveIcon = async (slot: Element, items: FileItem[] | null, id: string) => {
        const doc = slot.closest<HTMLElement>("[data-doc-id]")?.dataset.docId;
        const theme = getComputedStyle(slot).colorScheme === "dark" ? "dark" : "light";
        let path: string | undefined;
        if (items) {
            path = await resolveProjectIcon(items, id);
            if (!path) return;
        }
        const result = await post(
            doc ? "/api/icon" : "/api/site-icon",
            {
                ...(doc ? { file: `${doc}.md` } : {}),
                ...(path ? { path } : { data: null }),
                theme,
            },
            id,
        );
        if (!doc && id === workspaceId() && result.images) {
            const image = document.querySelector(
                "#site-icon-slot > :is(.site-icon-variants, #site-icon)",
            );
            if (image) image.outerHTML = result.images;
        }
    };
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const slot = target?.closest(iconSlot);
        const id = workspaceId();
        if (!slot || !writable(id)) return;
        if (target?.closest(".nav-icon-clear")) {
            event.preventDefault();
            void run(() => saveIcon(slot, null, id));
        } else if (target?.closest(".nav-icon-pick")) {
            event.preventDefault();
            void run(async () => {
                const icon = await chooseProjectIcon(id);
                if (icon) await saveIcon(slot, [icon], id);
            });
        }
    });
    const pluginDrag = (event: DragEvent) => {
        const data = event.dataTransfer;
        if (!data?.types.includes("Files")) return false;
        return data.files.length
            ? [...data.files].every((file) => /\.zip$/i.test(file.name))
            : [...data.items].some((item) => /zip/i.test(item.type));
    };
    const targetOf = (event: DragEvent) => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest("#nav-extensions") && pluginDrag(event)) return null;
        return target?.closest(
            `${iconSlot}, #nav-tools, #files-manager, #nav-docs .nav-doc-row, #nav-docs .nav-placeholder, #nav-docs`,
        );
    };
    const clearOver = () => {
        for (const node of document.querySelectorAll(".file-drop-over"))
            node.classList.remove("file-drop-over");
    };
    document.addEventListener("dragenter", (event) => {
        if (!hasFileItems(event) || !writable(workspaceId())) return;
        depth++;
        document.body.classList.add("files-dragging");
        document.body.classList.toggle("files-plugin-drag", pluginDrag(event));
    });
    document.addEventListener("dragover", (event) => {
        if (!hasFileItems(event) || !writable(workspaceId())) return;
        event.preventDefault();
        const target = targetOf(event);
        document.body.classList.add("files-dragging");
        document.body.classList.toggle("files-plugin-drag", pluginDrag(event));
        document.body.classList.toggle("files-over", target?.id === "nav-tools" && !busy);
        clearOver();
        if (
            !target ||
            busy ||
            (target.id === "files-manager" && !event.dataTransfer?.types.includes("Files"))
        )
            return;
        const marker =
            target.id === "files-manager" && event.target instanceof Element
                ? (event.target.closest("tr[data-path]") ?? target)
                : target;
        marker.classList.add("file-drop-over");
        if (event.dataTransfer)
            event.dataTransfer.dropEffect = event.dataTransfer.types.includes(
                "application/x-dooc-files",
            )
                ? "link"
                : "copy";
    });
    document.addEventListener("dragleave", (event) => {
        if (hasFileItems(event) && --depth <= 0) {
            clearDrag();
            clearOver();
        }
    });
    document.addEventListener(
        "drop",
        (event) => {
            clearDrag();
            clearOver();
            if (!hasFileItems(event)) return;
            const target = targetOf(event);
            const id =
                (target instanceof HTMLElement && target.dataset.fileWorkspace) || workspaceId();
            if (
                !target ||
                !writable(id) ||
                (target.id === "files-manager" && !event.dataTransfer?.types.includes("Files"))
            )
                return;
            event.preventDefault();
            event.stopPropagation();
            void run(async () => {
                const items = droppedFiles(event, id);
                if (target.matches(iconSlot)) return saveIcon(target, items, id);
                if (target.closest("#nav-docs")) {
                    if (!items.length || items.some((item) => !itemName(item).endsWith(".md")))
                        throw new Error(t("Choose Markdown files to add pages"));
                    const parent =
                        target.closest<HTMLElement>(".nav-item[data-doc-id]")?.dataset.docId ??
                        document.getElementById("nav-docs")?.dataset.parent;
                    const result = await placeFiles(items, id);
                    if (!result) return;
                    for (const path of new Set(result.paths)) {
                        if (!Object.hasOwn(result.documents, path))
                            await post(
                                "/api/create",
                                {
                                    path,
                                    reference: true,
                                    title: itemName(path).slice(0, -3),
                                    parent: parent || undefined,
                                },
                                id,
                            );
                    }
                    return;
                }
                const row =
                    event.target instanceof Element
                        ? event.target.closest<HTMLElement>("tr[data-path]")
                        : null;
                const path = row?.dataset.path ?? "";
                const directory =
                    target.id === "files-manager" && row
                        ? row?.querySelector(".files-folder")
                            ? path
                            : path.slice(0, Math.max(0, path.lastIndexOf("/")))
                        : undefined;
                count = 0;
                total = items.length;
                const result = await placeFiles(items, id, {
                    directory,
                    review: true,
                    progress: (value) => {
                        count = value;
                        state = "loading";
                        sync();
                    },
                });
                state = result?.paths.length ? "done" : "";
            });
        },
        true,
    );
    const end = () => {
        clearDrag();
        clearOver();
    };
    document.addEventListener("drop", (event) => {
        if (hasFileItems(event)) event.preventDefault();
    });
    document.addEventListener("dragend", end);
    window.addEventListener("blur", end);
    sync();
};
