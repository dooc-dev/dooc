import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceConnection, workspaceId } from "../../workspace/src/connection.js";
import { showNotice } from "./edit-dialog.js";
import { fileIcon, filesIcon, folderIcon } from "./file-icons.js";
import {
    MARKDOWN_DRAG_TYPE,
    placeFiles,
    registerDirectory,
    type FileSnapshot as Snapshot,
} from "./file-placement.js";
import { fileTree, parentDirectory } from "./file-tree.js";
import { openHistory } from "./history-ui.js";
import { t } from "./i18n.js";

type Row = { path: string; folder: boolean; depth: number };
let viewSequence = 0;

export const mountFiles = (
    openFile?: (file: string) => void,
    host = document.getElementById("files-manager"),
    workspaceKey = workspaceId(),
): (() => void) | undefined => {
    if (!host || host.dataset.mounted) return;
    host.dataset.mounted = "true";
    host.dataset.fileWorkspace = workspaceKey;
    const workspace = pageWorkspace(workspaceKey);
    let snapshot: Snapshot | undefined;
    let selected = new Set<string>();
    const opened = new Set<string>();
    let rows: Row[] = [];
    let anchor: string | undefined;
    let busy = false;
    let dragging = false;
    let refreshPending = false;
    let disposed = false;
    let drop: { directory: string } | undefined;
    const toolbar = document.createElement("div");
    toolbar.className = "files-toolbar";
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = t("Search files");
    search.setAttribute("aria-label", t("Search files"));
    const suggestions = document.createElement("datalist");
    suggestions.id = `file-search-suggestions-${++viewSequence}`;
    search.setAttribute("list", suggestions.id);
    const makeButton = (label: string, svg?: string) => {
        const b = document.createElement("button");
        b.type = "button";
        b.title = t(label);
        b.setAttribute("aria-label", t(label));
        if (svg) b.innerHTML = svg;
        else b.textContent = t(label);
        return b;
    };
    const refresh = makeButton("Reload", filesIcon("refresh"));
    const name = document.createElement("span");
    name.textContent = t("Name");
    const searchLabel = document.createElement("label");
    searchLabel.className = "resource-search";
    searchLabel.innerHTML = filesIcon("search");
    searchLabel.append(search);
    const history = makeButton("History", filesIcon("history"));
    history.addEventListener("click", () => {
        // Restoring rewrites files; the list is reloaded once the dialog is done.
        void openHistory(workspace).then(() => refresh.click());
    });
    void workspace
        .request<{ ops: string[] }>("hello")
        .then((info) => {
            history.hidden = !info.ops.includes("history");
        })
        .catch(() => {});
    const destination = makeButton("Default upload folder", folderIcon(false));
    destination.onclick = () =>
        void registerDirectory(workspaceKey).catch((error) => showNotice(String(error)));
    const upload = makeButton("Add files", filesIcon("upload"));
    const picker = document.createElement("input");
    picker.type = "file";
    picker.multiple = true;
    picker.hidden = true;
    upload.onclick = () => picker.click();
    picker.onchange = async () => {
        const files = [...(picker.files ?? [])];
        picker.value = "";
        try {
            await placeFiles(files, workspaceKey, { review: "always" });
            refreshFiles();
        } catch (error) {
            await showNotice(error instanceof Error ? error.message : String(error));
        }
    };
    toolbar.append(name, searchLabel, suggestions);
    if (
        !workspaceConnection(workspaceKey)?.readOnly &&
        document.body.dataset.versionReadOnly !== "true"
    )
        toolbar.append(upload, destination, picker);
    toolbar.append(history, refresh);
    const table = document.createElement("table");
    table.className = "files-table";
    table.setAttribute("aria-label", t("Files"));
    table.tabIndex = 0;
    const head = document.createElement("thead");
    head.innerHTML = `<tr><th scope="col"></th><th scope="col">${t("Size")}</th><th scope="col"></th></tr>`;
    head.querySelector("th")?.append(toolbar);
    const body = document.createElement("tbody");
    table.append(head, body);
    const viewport = document.createElement("div");
    viewport.className = "files-viewport";
    viewport.append(table);
    host.append(viewport);
    const request = (input: Record<string, unknown>) => workspace.request<Snapshot>("files", input);
    const state = () => {
        refresh.disabled = busy;
    };
    const perform = async (input: Record<string, unknown>) => {
        if (busy || disposed) return;
        busy = true;
        refresh.dataset.state = "loading";
        refresh.setAttribute("aria-busy", "true");
        state();
        try {
            snapshot = await request({ ...input, revision: snapshot?.revision });
            if (disposed) return;
            if (input.action !== "read") selected.clear();
            else
                for (const path of selected)
                    if (
                        !snapshot.files.some(
                            (file) => file.path === path || file.path.startsWith(`${path}/`),
                        )
                    )
                        selected.delete(path);
            render();
        } catch (error) {
            if (disposed) return;
            refresh.dataset.state = "error";
            refresh.title = error instanceof Error ? error.message : String(error);
            await showNotice(refresh.title);
        } finally {
            busy = false;
            refresh.removeAttribute("aria-busy");
            if (refresh.dataset.state === "loading") delete refresh.dataset.state;
            state();
            if (refreshPending && !dragging) refreshFiles();
        }
    };
    const refreshFiles = () => {
        if (disposed || !host.isConnected || !host.contains(refresh)) return;
        if (busy || dragging) {
            refreshPending = true;
            return;
        }
        refreshPending = false;
        void perform({ action: "read" });
    };
    const select = (
        path: string,
        event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
    ) => {
        const a = rows.findIndex((r) => r.path === anchor);
        const b = rows.findIndex((r) => r.path === path);
        if (event.shiftKey && a >= 0 && b >= 0) {
            if (!event.ctrlKey && !event.metaKey) selected.clear();
            for (const row of rows.slice(Math.min(a, b), Math.max(a, b) + 1))
                selected.add(row.path);
        } else {
            if (event.ctrlKey || event.metaKey) {
                if (selected.has(path)) selected.delete(path);
                else selected.add(path);
            } else selected = new Set([path]);
            anchor = path;
        }
        for (const tr of body.querySelectorAll<HTMLTableRowElement>("tr[data-path]")) {
            const yes = selected.has(tr.dataset.path ?? "");
            tr.classList.toggle("selected", yes);
            tr.setAttribute("aria-selected", String(yes));
        }
        state();
    };
    const render = () => {
        if (!snapshot || disposed) return;
        const active = body.contains(document.activeElement)
            ? (document.activeElement as HTMLElement)
            : null;
        const focusedPath = active?.closest<HTMLElement>("tr[data-path]")?.dataset.path;
        const focusSelector = active?.matches(".files-copy") ? ".files-copy" : ".files-folder, a";
        const scrollTop = viewport.scrollTop;
        const query = search.value.trim().toLowerCase();
        const dot = search.value.lastIndexOf(".");
        suggestions.replaceChildren(
            ...(dot < 0
                ? []
                : [
                      ...new Set(
                          snapshot.files
                              .filter((file) =>
                                  file.path.toLowerCase().endsWith(`.${file.extension}`),
                              )
                              .map((file) => file.extension),
                      ),
                  ]
                      .filter(Boolean)
                      .sort()
                      .map((extension) => {
                          const option = document.createElement("option");
                          option.value = search.value.slice(0, dot + 1) + extension;
                          return option;
                      })),
        );
        const files = snapshot.files.filter((file) => file.path.toLowerCase().includes(query));
        const children = fileTree(files.map((file) => file.path));
        rows = [];
        const walk = (dir: string, depth: number) => {
            for (const path of children.get(dir) ?? []) {
                const folder = children.has(path);
                rows.push({ path, folder, depth });
                if (folder && (opened.has(path) || query)) walk(path, depth + 1);
            }
        };
        walk("", 0);
        body.replaceChildren();
        const sizes = new Map(snapshot.files.map((f) => [f.path, f.size]));
        for (const file of snapshot.files)
            for (let dir = parentDirectory(file.path); dir; dir = parentDirectory(dir))
                sizes.set(dir, (sizes.get(dir) ?? 0) + file.size);
        for (const row of rows) {
            const tr = document.createElement("tr");
            tr.dataset.path = row.path;
            tr.draggable = true;
            tr.setAttribute("aria-selected", String(selected.has(row.path)));
            tr.classList.toggle("selected", selected.has(row.path));
            const name = document.createElement("td");
            const label = document.createElement("div");
            label.className = "files-name";
            label.style.paddingInlineStart = `${row.depth * 16}px`;
            const symbol = document.createElement("span");
            symbol.className = "files-symbol";
            symbol.setAttribute("aria-hidden", "true");
            const expanded = opened.has(row.path) || !!query;
            symbol.innerHTML = row.folder ? folderIcon(expanded) : fileIcon(row.path);
            const filename = document.createElement("span");
            filename.className = "files-basename";
            filename.textContent = row.path.split("/").pop() ?? "";
            if (row.folder) {
                const button = makeButton(row.path);
                button.className = "files-folder";
                button.setAttribute("aria-expanded", String(expanded));
                button.replaceChildren(symbol, filename);
                label.append(button);
            } else {
                const link = document.createElement("a");
                link.href = Object.hasOwn(snapshot.documents, row.path)
                    ? (snapshot.documents[row.path] as string)
                    : `/_files/file/${encodeURIComponent(row.path)}`;
                link.append(symbol, filename);
                link.title = row.path;
                label.append(link);
            }
            name.append(label);
            const size = document.createElement("td");
            const bytes = sizes.get(row.path);
            size.textContent =
                bytes === undefined
                    ? ""
                    : bytes < 1024
                      ? `${bytes} B`
                      : bytes < 1024 ** 2
                        ? `${(bytes / 1024).toFixed(1)} KB`
                        : bytes < 1024 ** 3
                          ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
                          : `${(bytes / 1024 ** 3).toFixed(1)} GB`;
            const copyCell = document.createElement("td");
            const copy = makeButton("Copy path", filesIcon("copy"));
            copy.className = "files-copy";
            copy.onclick = async (e) => {
                e.stopPropagation();
                copy.dataset.state = "loading";
                try {
                    await navigator.clipboard.writeText(row.path);
                    copy.dataset.state = "done";
                    copy.title = t("Copied");
                } catch {
                    copy.dataset.state = "error";
                    copy.title = t("Copy failed");
                }
            };
            copyCell.append(copy);
            tr.append(name, size, copyCell);
            tr.onclick = (e) => {
                select(row.path, e);
                if (e.ctrlKey || e.metaKey || e.shiftKey) {
                    e.preventDefault();
                } else if (row.folder) {
                    tr.querySelector<HTMLElement>(".files-folder")?.focus({ preventScroll: true });
                    if (opened.has(row.path)) opened.delete(row.path);
                    else opened.add(row.path);
                    render();
                } else if (openFile) {
                    e.preventDefault();
                    openFile(row.path);
                }
            };
            tr.ondragstart = (e) => {
                if (busy) {
                    e.preventDefault();
                    return;
                }
                if (!selected.has(row.path)) select(row.path, e);
                dragging = true;
                if (e.dataTransfer) {
                    const paths = [...selected];
                    e.dataTransfer.setData("application/x-dooc-files", JSON.stringify(paths));
                    if (paths.every((path) => path.endsWith(".md")))
                        e.dataTransfer.setData(MARKDOWN_DRAG_TYPE, "1");
                    e.dataTransfer.setData("application/x-dooc-workspace", workspaceKey);
                    e.dataTransfer.effectAllowed = "all";
                }
            };
            tr.ondragover = (e) => {
                if (!dragging || busy) return;
                e.preventDefault();
                delete viewport.dataset.drop;
                for (const node of body.querySelectorAll<HTMLElement>("[data-drop]"))
                    delete node.dataset.drop;
                if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
                tr.dataset.drop = "into";
                drop = { directory: row.folder ? row.path : parentDirectory(row.path) };
            };
            tr.ondrop = (e) => {
                if (!dragging || !drop) return;
                e.preventDefault();
                if (!selected.has(row.path))
                    void perform({ action: "move", paths: [...selected], ...drop });
            };
            tr.ondragend = () => {
                dragging = false;
                drop = undefined;
                delete viewport.dataset.drop;
                for (const node of body.querySelectorAll<HTMLElement>("[data-drop]"))
                    delete node.dataset.drop;
                if (refreshPending) refreshFiles();
            };
            body.append(tr);
        }
        if (!rows.length) {
            const tr = document.createElement("tr");
            const td = document.createElement("td");
            td.colSpan = 3;
            td.className = "files-placeholder";
            td.textContent = t("No results");
            tr.append(td);
            body.append(tr);
        }
        state();
        if (active) {
            let path = focusedPath;
            let target: HTMLElement | null = null;
            while (path && !target) {
                target = body.querySelector<HTMLElement>(
                    `tr[data-path="${CSS.escape(path)}"] ${focusSelector}`,
                );
                path = parentDirectory(path);
            }
            (target ?? table).focus({ preventScroll: true });
        }
        viewport.scrollTop = scrollTop;
    };
    search.oninput = render;
    refresh.onclick = () => void perform({ action: "read" });
    viewport.ondragover = (e) => {
        if (!dragging || busy || (e.target as Element).closest("tr[data-path]")) return;
        e.preventDefault();
        for (const node of body.querySelectorAll<HTMLElement>("[data-drop]"))
            delete node.dataset.drop;
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        viewport.dataset.drop = "into";
        drop = { directory: "" };
    };
    viewport.ondrop = (e) => {
        if (!dragging || !drop || (e.target as Element).closest("tr[data-path]")) return;
        e.preventDefault();
        void perform({ action: "move", paths: [...selected], ...drop });
    };
    table.onkeydown = (e) => {
        if (e.target === search) return;
        if ((e.ctrlKey || e.metaKey) && e.key === "a") {
            e.preventDefault();
            selected = new Set(rows.map((r) => r.path));
            render();
        }
        if (e.key === "Escape") {
            selected.clear();
            render();
        }
    };
    const dispose = (): void => {
        disposed = true;
        stopChanges();
        document.removeEventListener("docs:files-changed", refreshFiles);
        document.removeEventListener("docs:ui-language", relocalize);
        delete host.dataset.mounted;
        delete host.dataset.fileWorkspace;
    };
    const relocalize = (): void => {
        for (const [button, label] of [
            [upload, "Add files"],
            [destination, "Default upload folder"],
        ] as const) {
            button.title = t(label);
            button.setAttribute("aria-label", t(label));
        }
        name.textContent = t("Name");
        search.placeholder = t("Search files");
        search.setAttribute("aria-label", t("Search files"));
        table.setAttribute("aria-label", t("Files"));
        const sizeHeading = head.querySelectorAll("th")[1];
        if (sizeHeading) sizeHeading.textContent = t("Size");
        history.title = t("History");
        history.setAttribute("aria-label", t("History"));
        refresh.title = t("Reload");
        refresh.setAttribute("aria-label", t("Reload"));
        render();
    };
    const stopChanges = workspace.on("change", (data) => {
        if ((data as { kind?: string }).kind === "content") refreshFiles();
    });
    document.addEventListener("docs:ui-language", relocalize);
    void perform({ action: "read" });
    document.addEventListener("docs:files-changed", refreshFiles);
    return () => dispose();
};
