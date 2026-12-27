import type { FileViewerElement } from "../../../plugins/src/index.js";
import { fileViewFallback, previewLoading } from "../../engine/src/core/file-view.js";
import {
    fileExtension,
    isSkillFile,
    localFile,
    manifestDirectory,
} from "../../engine/src/core/files.js";
import { fileOnlyViewers, type PreviewerId } from "../../engine/src/core/previewers.js";
import { textfileName } from "../../engine/src/core/textfile.js";
import { watchWorkspaceFile } from "../../workspace/src/client.js";
import {
    workspaceConnection,
    workspaceFetch,
    workspaceId,
} from "../../workspace/src/connection.js";
import {
    loadFileViewers,
    mappedViewer,
    usesBundledMarkup,
    viewerRegistry,
    viewerTag,
    watchViewerPreferences,
} from "./file-viewer-registry.js";
import { mountInlineRules, offerFileRules } from "./inline-rule-views.js";
import { projectViewer, watchProjectViewers } from "./project-viewers.js";
import { mountUrlViewers } from "./url-viewers.js";

export const viewerScope = (workspace: string, project: string) =>
    JSON.stringify([workspaceConnection(workspace)?.family ?? workspace, project]);

export const mountFileViewers = (page = document, tabLifetime?: AbortSignal) => {
    const body = page.body as HTMLElement & { fileViewersMounted?: boolean };
    if (body.fileViewersMounted) return;
    body.fileViewersMounted = true;
    const registry = viewerRegistry(page);
    const { target } = registry;
    const scopeOf = (element: Element) =>
        viewerScope(
            element.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId(),
            element.closest<HTMLElement>("[data-viewer-scope]")?.dataset.viewerScope ??
                page.body.dataset.viewerScope ??
                "",
        );
    class FileView extends target.HTMLElement {
        private key?: string;
        private revision = 0;
        private staticNodes?: Node[];
        private path = "";
        private workspace = "";
        private watch?: AbortController;
        private pending?: AbortController;
        private offer?: () => void;
        connectedCallback() {
            void this.refresh();
        }
        disconnectedCallback() {
            this.revision++;
            this.key = undefined;
            this.pending?.abort();
            this.watch?.abort();
            this.watch = undefined;
        }
        connectedMoveCallback() {}
        static get observedAttributes() {
            return ["data-file", "data-source", "data-origin"];
        }
        attributeChangedCallback() {
            if (this.isConnected) void this.refresh();
        }
        ownsStaticNode(node: Node) {
            return this.staticNodes?.includes(node) ?? false;
        }
        async refresh() {
            // A registered element can connect before the parser appends its static content.
            await Promise.resolve();
            if (!this.isConnected || tabLifetime?.aborted) return;
            const workspace =
                this.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId();
            const scope = scopeOf(this);
            const parent = this.parentElement?.closest<FileView>("dooc-file-view");
            const file =
                (this.hasAttribute("data-relative")
                    ? manifestDirectory(
                          parent?.closest<HTMLElement>("[data-origin]")?.dataset.origin,
                      )
                    : "") + (this.dataset.file ?? "");
            if (this.workspace !== workspace || this.path !== file) {
                this.watch?.abort();
                this.watch = undefined;
                this.workspace = workspace;
                this.path = file;
            }
            const source = this.dataset.source;
            const key = JSON.stringify([workspace, scope, file, source]);
            let cyclic = false;
            for (
                let node = parent;
                node;
                node = node.parentElement?.closest<FileView>("dooc-file-view")
            )
                if (node.path === file && !this.hasAttribute("data-inline")) {
                    cyclic = true;
                    break;
                }
            const ext = fileExtension(file);
            const mapped = cyclic
                ? undefined
                : mappedViewer(
                      scope,
                      ext,
                      this.hasAttribute("data-record") ||
                          (page.body.dataset.viewerRecords ?? "").split(",").includes(ext),
                      !!this.closest("[data-minimum]") || page.body.hasAttribute("data-minimum"),
                      projectViewer(this, ext),
                  );
            const selection = JSON.stringify([
                key,
                cyclic,
                mapped?.name,
                mapped?.release?.hash,
                this.hasAttribute("data-header"),
            ]);
            if (selection === this.key) {
                this.offer?.();
                return;
            }
            this.key = selection;
            this.offer = undefined;
            const revision = ++this.revision;
            this.pending?.abort();
            const fallback = () =>
                fileViewFallback(
                    {
                        file,
                        label: this.dataset.label,
                        inline: this.hasAttribute("data-inline"),
                        source: source === undefined ? undefined : JSON.parse(source),
                    },
                    !tabLifetime && !this.hasAttribute("data-no-link"),
                );
            if (!this.staticNodes && this.dataset.standard) this.staticNodes = [...this.childNodes];
            if (
                cyclic ||
                (!this.hasAttribute("data-inline") && !localFile(file) && !isSkillFile(file))
            ) {
                delete this.dataset.viewerFile;
                this.innerHTML = fallback();
                return;
            }
            if (mapped && tabLifetime && !this.watch && !this.hasAttribute("data-inline")) {
                this.watch = new AbortController();
                watchWorkspaceFile(
                    workspace,
                    file,
                    () => this.reloadFile(),
                    AbortSignal.any([tabLifetime, this.watch.signal]),
                );
            }
            let signal: AbortSignal | undefined;
            if (tabLifetime) {
                this.pending = new AbortController();
                signal = AbortSignal.any([tabLifetime, this.pending.signal]);
            }
            const readFile = async () => {
                if (source !== undefined)
                    return new target.File([JSON.parse(source)], textfileName(file));
                const response = await workspaceFetch(
                    `/api/viewer-file?file=${encodeURIComponent(file)}`,
                    signal ? { signal } : undefined,
                    workspace,
                );
                if (!response.ok) throw new Error("File preview unavailable");
                return new target.File([await response.arrayBuffer()], textfileName(file));
            };
            // All alternate views of this revision share the primary viewer's File.
            let reading: Promise<File> | undefined;
            const getFile = () => (reading ??= readFile());
            const offer = () => {
                this.offer = offer;
                if (!tabLifetime)
                    void offerFileRules(
                        registry,
                        scope,
                        this,
                        getFile,
                        () => this.revision === revision && this.isConnected,
                    ).catch(() => {});
            };
            if (!mapped) {
                delete this.dataset.viewerFile;
                this.innerHTML = fallback();
                offer();
                return;
            }
            this.dataset.viewerFile = file;
            // A separate file tab starts empty. Keep a working preview during a reload.
            if (
                !this.hasChildNodes() &&
                !mapped.release &&
                fileOnlyViewers.has(mapped.name as PreviewerId)
            )
                this.innerHTML = previewLoading(mapped.name);
            // The deferred preview already owns the built-in viewer's request and retries.
            if (
                mapped.name === this.dataset.standard &&
                !mapped.release &&
                this.querySelector(
                    ":scope > .fig > [data-figure-preview], :scope > [data-figure-preview]",
                )
            ) {
                offer();
                return;
            }
            try {
                const [tag, data, hydrate] = await Promise.all([
                    viewerTag(registry, mapped, this.hasAttribute("data-header")),
                    getFile(),
                    mapped.name === this.dataset.standard && usesBundledMarkup(mapped),
                ]);
                if (this.revision !== revision || !this.isConnected || signal?.aborted) return;
                this.removeAttribute("title");
                const mounted = this.firstElementChild as FileViewerElement | null;
                if (hydrate && this.staticNodes && mounted?.localName === tag) {
                    mounted.file = data;
                    offer();
                    return;
                }
                const viewer = page.createElement(tag) as FileViewerElement & {
                    moveBefore?: (child: Node, before: Node | null) => void;
                };
                viewer.file = data;
                if (hydrate && this.staticNodes) {
                    this.append(viewer);
                    for (const child of this.staticNodes) {
                        if (child.isConnected && viewer.moveBefore) viewer.moveBefore(child, null);
                        else viewer.append(child);
                    }
                    for (const child of [...this.childNodes]) if (child !== viewer) child.remove();
                } else this.replaceChildren(viewer);
                offer();
            } catch (error) {
                if (this.revision !== revision || !this.isConnected || tabLifetime?.aborted) return;
                this.key = undefined;
                if (
                    tabLifetime &&
                    this.firstElementChild &&
                    !this.firstElementChild.hasAttribute("data-preview-loading")
                )
                    return;
                if (
                    !this.dataset.standard ||
                    mapped.release ||
                    mapped.name !== this.dataset.standard
                )
                    this.innerHTML = fallback();
                this.title = error instanceof Error ? error.message : String(error);
            }
        }
        fileChanged(workspace: string, files: string[]) {
            if (
                this.workspace !== workspace ||
                !files.includes(this.path) ||
                this.hasAttribute("data-source")
            )
                return;
            this.reloadFile();
        }
        private reloadFile() {
            this.key = undefined;
            this.staticNodes = undefined;
            this.removeAttribute("data-standard");
            if (this.hasAttribute("data-source")) this.removeAttribute("data-source");
            else void this.refresh();
        }
    }
    const { customElements } = target;
    if (!customElements.get("dooc-file-view")) customElements.define("dooc-file-view", FileView);
    const refresh = () => {
        for (const slot of page.querySelectorAll<FileView>("dooc-file-view")) void slot.refresh();
    };
    document.addEventListener("dooc:file-viewers", refresh, { signal: tabLifetime });
    if (tabLifetime) return;
    document.addEventListener("dooc:workspace-changed", refresh);
    document.addEventListener("dooc:content-changed", (event) => {
        const { workspace, files } = (event as CustomEvent<{ workspace: string; files: string[] }>)
            .detail;
        for (const slot of document.querySelectorAll<FileView>("dooc-file-view"))
            slot.fileChanged(workspace, files);
    });
    mountInlineRules(registry, scopeOf);
    mountUrlViewers(registry, scopeOf);
    watchProjectViewers();
    watchViewerPreferences();
    void loadFileViewers();
};
