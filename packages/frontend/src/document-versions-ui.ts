import type { DocumentVersionList } from "../../engine/src/core/document-version.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceConnection, workspaceId } from "../../workspace/src/connection.js";
import { connectServer } from "../../workspace/src/socket-connection.js";
import { gitIcon } from "./git-controls.js";
import { t } from "./i18n.js";
import { mountSelectPickers } from "./language-picker.js";

export const mountDocumentVersions = () => {
    const footer = document.getElementById("document-versions");
    const loading = footer?.querySelector(".version-select");
    if (!footer || !loading || footer.querySelector("#document-version-select")) return;
    const select = document.createElement("select");
    select.id = "document-version-select";
    select.setAttribute("aria-label", t("version"));
    select.dataset.i18nAriaLabel = "version";
    select.dataset.placeholder = "";
    select.disabled = true;
    loading.replaceWith(select);
    mountSelectPickers(t, [select]);
    const status = document.createElement("p");
    status.tabIndex = 0;
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.hidden = true;
    footer.append(status);
    const showError = (error: unknown) => {
        const label = document.createElement("span");
        label.dataset.i18n = "Version unavailable";
        label.textContent = t("Version unavailable");
        status.replaceChildren(gitIcon("Validation errors"), label);
        status.dataset.sidebarTip = error instanceof Error ? error.message : String(error);
        status.hidden = false;
    };
    let sequence = 0;
    let basePath = "";
    let currentWorkspace: string | undefined;
    let currentManifest: string | undefined;
    const section = (): string | undefined =>
        (document.body.dataset.documentManifest ??
            JSON.parse(document.getElementById("boot")?.textContent || "{}").origin) ||
        undefined;
    let unsubscribe: (() => void) | undefined;
    const refresh = async () => {
        const request = ++sequence;
        const id = workspaceId();
        const manifest = section();
        if (id !== currentWorkspace || manifest !== currentManifest) {
            // The previous version stays on screen, inactive, until the new list arrives.
            select.disabled = true;
            select.dataset.placeholder = "";
            footer.setAttribute("aria-busy", "true");
            status.hidden = true;
        }
        currentWorkspace = id;
        currentManifest = manifest;
        try {
            const hello = await pageWorkspace(id).request<{ ops: string[] }>("hello");
            if (request !== sequence || id !== workspaceId() || manifest !== section()) return;
            if (!hello.ops.includes("versions")) {
                select.replaceChildren();
                delete select.dataset.gitDraft;
                select.disabled = true;
                status.hidden = true;
                return;
            }
            const data = await pageWorkspace(id).request<DocumentVersionList>("versions", {
                action: "list",
                display: true,
                manifest,
            });
            if (request !== sequence || id !== workspaceId() || manifest !== section()) return;
            basePath = data.basePath ?? "";
            select.toggleAttribute("data-git-draft", !!data.gitDraft);
            const options = [...select.options];
            if (
                select.value !== (data.selected ?? "") ||
                options.length !== data.versions.length ||
                !!options[0]?.dataset.working !== !!data.workingBranch ||
                options.some((option, index) => option.value !== data.versions[index]?.version)
            ) {
                select.replaceChildren(
                    ...data.versions.map((row, index) => {
                        if (data.workingBranch) {
                            const option = new Option(`${row.version}+`, row.version);
                            option.dataset.working = "true";
                            return option;
                        }
                        const option = new Option(
                            index === 0 ? `${row.version} latest` : row.version,
                            row.version,
                        );
                        option.dataset.status = index === 0 ? "latest" : "";
                        return option;
                    }),
                );
                select.value = data.selected ?? "";
            }
            select.disabled = !data.showSelector || !data.versions.length;
            status.hidden = true;
            footer.dataset.readOnly = String(!!workspaceConnection(id)?.readOnly);
        } catch (error) {
            if (request !== sequence || id !== workspaceId() || manifest !== section()) return;
            select.replaceChildren();
            delete select.dataset.gitDraft;
            showError(error);
        } finally {
            if (request === sequence) {
                select.dataset.placeholder = "—";
                footer.setAttribute("aria-busy", "false");
            }
        }
    };
    select.addEventListener("change", () => {
        if (select.disabled || !select.value) return;
        const request = ++sequence;
        const from = workspaceId();
        const version = select.value;
        select.disabled = true;
        void (async () => {
            const connection =
                workspaceConnection(from) ??
                (await connectServer(`${location.origin}/api/workspace`, true));
            if (!connection.openVersion)
                throw new Error("Version switching is unavailable for this workspace");
            const next = await connection.openVersion(version, section());
            if (workspaceId() !== from) return;
            const path =
                document.body.dataset.documentPath ??
                (JSON.parse(document.getElementById("boot")?.textContent || "{}").path as
                    | string
                    | undefined);
            document.dispatchEvent(
                new CustomEvent("dooc:select-workspace", {
                    detail: {
                        id: next.id,
                        from,
                        path: path && basePath ? path.slice(basePath.length) || "/" : path,
                    },
                }),
            );
        })()
            .catch((error) => {
                if (request === sequence) showError(error);
            })
            .finally(() => {
                if (request === sequence) select.disabled = false;
            });
    });
    const refreshDocument = () => {
        if (workspaceId() !== currentWorkspace || section() !== currentManifest) void refresh();
    };
    const watch = () => {
        unsubscribe?.();
        unsubscribe = pageWorkspace().on("change", (event) => {
            const { files } = event as { files?: string[] };
            if (files?.length && files.every((file) => file === ".git/index")) return;
            void refresh();
        });
        refreshDocument();
    };
    document.addEventListener("dooc:workspace-changed", watch);
    document.addEventListener("dooc:document-changed", refreshDocument);
    watch();
};
