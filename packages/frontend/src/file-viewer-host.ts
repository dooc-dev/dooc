import type { FileViewerElement } from "../../../plugins/src/index.js";
import { fileViewFallback } from "../../engine/src/core/file-view.js";
import {
    fileExtension,
    isSkillFile,
    localFile,
    manifestDirectory,
} from "../../engine/src/core/files.js";
import { textfileName } from "../../engine/src/core/textfile.js";
import {
    workspaceConnection,
    workspaceFetch,
    workspaceId,
} from "../../workspace/src/connection.js";
import {
    loadFileViewers,
    mappedViewer,
    usesBundledMarkup,
    viewerTag,
    watchViewerPreferences,
} from "./file-viewer-registry.js";

export const viewerScope = (workspace: string, project: string) =>
    JSON.stringify([workspaceConnection(workspace)?.family ?? workspace, project]);

export const mountFileViewers = () => {
    const body = document.body as HTMLElement & { fileViewersMounted?: boolean };
    if (body.fileViewersMounted) return;
    body.fileViewersMounted = true;
    class FileView extends HTMLElement {
        private key?: string;
        private revision = 0;
        private staticNodes?: Node[];
        private path = "";
        private workspace = "";
        connectedCallback() {
            void this.refresh();
        }
        disconnectedCallback() {
            this.revision++;
            this.key = undefined;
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
            if (!this.isConnected) return;
            const workspace =
                this.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId();
            this.workspace = workspace;
            const project =
                this.closest<HTMLElement>("[data-viewer-scope]")?.dataset.viewerScope ??
                document.body.dataset.viewerScope ??
                "";
            const scope = viewerScope(workspace, project);
            const parent = this.parentElement?.closest<FileView>("dooc-file-view");
            const file =
                (this.hasAttribute("data-relative")
                    ? manifestDirectory(
                          parent?.closest<HTMLElement>("[data-origin]")?.dataset.origin,
                      )
                    : "") + (this.dataset.file ?? "");
            this.path = file;
            const source = this.dataset.source;
            const key = JSON.stringify([workspace, project, file, source]);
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
            const mapped =
                !cyclic &&
                mappedViewer(
                    scope,
                    ext,
                    this.hasAttribute("data-record") ||
                        (document.body.dataset.viewerRecords ?? "").split(",").includes(ext),
                    !!this.closest("[data-minimum]") || document.body.hasAttribute("data-minimum"),
                );
            const selection = JSON.stringify([key, mapped, this.hasAttribute("data-header")]);
            if (selection === this.key) return;
            this.key = selection;
            const revision = ++this.revision;
            const fallback = () =>
                fileViewFallback(
                    {
                        file,
                        label: this.dataset.label,
                        inline: this.hasAttribute("data-inline"),
                        source: source === undefined ? undefined : JSON.parse(source),
                    },
                    !this.hasAttribute("data-no-link"),
                );
            if (!this.staticNodes && this.dataset.standard) this.staticNodes = [...this.childNodes];
            if (
                !mapped ||
                (!this.hasAttribute("data-inline") && !localFile(file) && !isSkillFile(file))
            ) {
                this.innerHTML = fallback();
                return;
            }
            // The deferred preview already owns the built-in viewer's request and retries.
            if (
                mapped.name === this.dataset.standard &&
                !mapped.hash &&
                this.querySelector(
                    ":scope > .fig > [data-figure-preview], :scope > [data-figure-preview]",
                )
            )
                return;
            try {
                const getFile = async () => {
                    if (source !== undefined)
                        return new File([JSON.parse(source)], textfileName(file));
                    const response = await workspaceFetch(
                        `/api/viewer-file?file=${encodeURIComponent(file)}`,
                        undefined,
                        workspace,
                    );
                    if (!response.ok) throw new Error("File preview unavailable");
                    return new File([await response.arrayBuffer()], textfileName(file));
                };
                const [tag, data, hydrate] = await Promise.all([
                    viewerTag(mapped.name, this.hasAttribute("data-header")),
                    getFile(),
                    mapped.name === this.dataset.standard && usesBundledMarkup(mapped.name),
                ]);
                if (this.revision !== revision || !this.isConnected) return;
                const mounted = this.firstElementChild as FileViewerElement | null;
                if (hydrate && this.staticNodes && mounted?.localName === tag) {
                    mounted.file = data;
                    return;
                }
                const viewer = document.createElement(tag) as FileViewerElement & {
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
            } catch (error) {
                if (this.revision !== revision || !this.isConnected) return;
                this.key = undefined;
                if (!this.dataset.standard || mapped.hash || mapped.name !== this.dataset.standard)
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
            this.key = undefined;
            this.staticNodes = undefined;
            this.removeAttribute("data-standard");
            void this.refresh();
        }
    }
    if (!customElements.get("dooc-file-view")) customElements.define("dooc-file-view", FileView);
    const refresh = () => {
        for (const slot of document.querySelectorAll<FileView>("dooc-file-view"))
            void slot.refresh();
    };
    document.addEventListener("dooc:file-viewers", refresh);
    document.addEventListener("dooc:workspace-changed", refresh);
    document.addEventListener("dooc:content-changed", (event) => {
        const { workspace, files } = (event as CustomEvent<{ workspace: string; files: string[] }>)
            .detail;
        for (const slot of document.querySelectorAll<FileView>("dooc-file-view"))
            slot.fileChanged(workspace, files);
    });
    watchViewerPreferences();
    void loadFileViewers();
};
