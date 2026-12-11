import type { RootSource } from "../../engine/src/compiler/root-page.js";
import { tocReference, tocUrl } from "../../engine/src/core/toc-library.js";
import { applicationHref, clientPath, workspacePage } from "../../workspace/src/client-path.js";
import {
    workspaceConnection,
    workspaceFetch,
    workspaceId,
} from "../../workspace/src/connection.js";
import { showDialog, showNotice } from "./edit-dialog.js";
import { t } from "./i18n.js";
import { sidebarWindow } from "./sidebar-removal.js";

export const mountRootPageEditor = (): void => {
    document.addEventListener("click", async (event) => {
        const button =
            event.target instanceof Element &&
            event.target.closest<HTMLButtonElement>("[data-root-source]");
        const workspace = workspaceId();
        if (
            !button ||
            button.disabled ||
            workspaceConnection(workspace)?.readOnly ||
            document.body.dataset.versionReadOnly === "true"
        )
            return;
        button.disabled = true;
        const request = async (body: Record<string, unknown>): Promise<RootSource> => {
            const response = await workspaceFetch(
                "/api/root-source",
                {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(body),
                },
                workspace,
            );
            const data = await response.json();
            if (!response.ok) throw new Error(data.error ?? String(response.status));
            return data;
        };
        try {
            const source = await request({ action: "read" });
            if (workspace !== workspaceId()) return;
            const form = document.createElement("div");
            form.className = "root-source-fields";
            const kindLabel = document.createElement("label");
            kindLabel.textContent = t("Root page content");
            const kind = document.createElement("select");
            for (const [value, label] of [
                ["contents", "Table of contents"],
                ["markdown", "Markdown"],
                ["url", "URL"],
            ] as const)
                kind.add(new Option(t(label), value));
            if (source.kind === "collection")
                kind.add(new Option(t("Current collection"), "collection"));
            kind.value = source.kind;
            kindLabel.append(kind);
            const field = document.createElement("label");
            const label = document.createElement("span");
            const input = document.createElement("input");
            input.type = "text";
            input.spellcheck = false;
            input.required = true;
            field.append(label, input);
            const contents = tocReference(source.url);
            const depth = document.createElement("label");
            depth.className = "root-source-depth";
            const recursive = document.createElement("input");
            recursive.type = "checkbox";
            recursive.checked = contents?.recursive ?? true;
            depth.append(recursive, t("Include all descendants"));
            form.append(kindLabel, field, depth);
            const values: Record<string, string> = {
                markdown: "home.md",
                url: "",
                [source.kind]: source.url,
                contents: contents?.file ?? source.manifest,
            };
            const update = () => {
                depth.hidden = kind.value !== "contents";
                field.hidden = kind.value === "collection";
                label.textContent = t(
                    kind.value === "contents"
                        ? "Page or manifest file"
                        : kind.value === "markdown"
                          ? "Markdown file"
                          : "URL",
                );
                input.value = values[kind.value] ?? "";
            };
            kind.onchange = update;
            input.oninput = () => {
                values[kind.value] = input.value;
            };
            update();
            const answer = await showDialog(t("Edit root page"), form, [
                { value: "", label: t("Cancel") },
                {
                    value: "save",
                    label: t("Save"),
                    valid: () => field.hidden || input.reportValidity(),
                },
            ]);
            if (answer !== "save" || workspace !== workspaceId() || kind.value === "collection")
                return;
            const url =
                kind.value === "contents"
                    ? tocUrl(input.value.trim(), recursive.checked)
                    : input.value.trim();
            if (source.kind === kind.value && source.url === url) return;
            if (
                sidebarWindow.__docsBeforeRemoval &&
                !(await sidebarWindow.__docsBeforeRemoval(
                    { ids: source.id ? [source.id] : [], paths: ["/"], files: [] },
                    workspace,
                ))
            )
                return;
            await request({ action: "save", kind: kind.value, url, revision: source.revision });
            if (workspace !== workspaceId()) return;
            await sidebarWindow.__docsRefreshSidebar?.();
            const title = document.getElementById("site-title");
            if (title) {
                if (/^https?:\/\//i.test(url)) title.dataset.jumpUrl = url;
                else delete title.dataset.jumpUrl;
            }
            document.dispatchEvent(new Event("docs:files-changed"));
            const editor = window as Window & {
                __docsNavigate?: (
                    path: string,
                    hash: string,
                    popped?: URL,
                    reload?: boolean,
                ) => Promise<void>;
            };
            if (editor.__docsNavigate) await editor.__docsNavigate("/", "", undefined, true);
            else location.assign(applicationHref(clientPath("/") + workspacePage().search));
        } catch (error) {
            await showNotice(error instanceof Error ? error.message : String(error));
        } finally {
            button.disabled = false;
        }
    });
};
