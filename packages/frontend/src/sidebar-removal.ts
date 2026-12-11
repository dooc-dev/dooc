import type {
    RemovalPreview,
    RemovalResult,
    RemovalReview,
} from "../../engine/src/compiler/sidebar-removal.js";
import { escapeHtml } from "../../engine/src/core/escape-html.js";
import {
    applicationHref,
    clientPath,
    workspacePage,
    workspacePath,
} from "../../workspace/src/client-path.js";
import {
    workspaceConnection,
    workspaceFetch,
    workspaceId,
} from "../../workspace/src/connection.js";
import { showDialog, showNotice } from "./edit-dialog.js";
import { filesIcon } from "./file-icons.js";
import { applyUiLanguage, t } from "./i18n.js";

export const sidebarWindow = globalThis as unknown as Window & {
    __docsRefreshSidebar?: () => Promise<void>;
    __docsBeforeRemoval?: (scope: RemovalPreview["entry"], workspace: string) => Promise<boolean>;
    __docsAfterRemoval?: (result: RemovalResult, workspace: string) => Promise<void>;
};

async function chooseRemoval(
    title: string,
    plan: RemovalPreview,
    selected: Set<string>,
    deleteFiles: Set<string>,
) {
    const form = document.createElement("div");
    form.className = "sidebar-removal";
    const modes = (label: string) =>
        `<span class="removal-modes" role="group" aria-label="${escapeHtml(label)}">${(
            ["link", "file"] as const
        )
            .map((mode) => {
                const name = escapeHtml(
                    t(mode === "link" ? "Remove sidebar reference" : "Delete source files"),
                );
                return `<button type="button" data-mode="${mode}" aria-label="${name}" title="${name}" aria-pressed="false">${filesIcon(mode)}</button>`;
            })
            .join("")}</span>`;
    const children = new Map<string | undefined, typeof plan.pages>();
    for (const page of plan.pages) {
        const group = children.get(page.parent) ?? [];
        group.push(page);
        children.set(page.parent, group);
    }
    const rows = (parent?: string, depth = 0): string =>
        (children.get(parent) ?? [])
            .map((page) => {
                const id = escapeHtml(page.id);
                const label = escapeHtml(parent ? page.title : title);
                const sources =
                    page.files.length > 1
                        ? `<details class="removal-sources" hidden><summary>${escapeHtml(t("Source files"))}</summary>${page.files.map((file) => `<label><input type="checkbox" data-source value="${escapeHtml(file)}">${escapeHtml(file)}</label>`).join("")}</details>`
                        : "";
                const nested = children.has(page.id)
                    ? `<ul class="nav-tree" style="--removal-depth:${depth + 1}">${rows(page.id, depth + 1)}</ul>`
                    : "";
                return `<li class="nav-item" data-page="${id}"><div class="nav-row removal-row"><label title="${escapeHtml(page.paths[0] ?? "")}"><input type="checkbox" data-select value="${id}"><span>${label}</span></label>${modes(parent ? page.title : title)}</div>${sources}${nested}</li>`;
            })
            .join("");
    const allLabel = escapeHtml(t("Select all"));
    form.innerHTML = `<div class="removal-scroll"><div class="removal-row removal-all"><label><input type="checkbox" data-all><span>${allLabel}</span></label>${modes(t("All pages"))}</div><ul class="removal-tree">${rows()}</ul></div>`;
    const answer = showDialog(t("Delete"), form, [
        { value: "", label: t("Cancel") },
        { value: "review", label: t("Delete"), valid: () => selected.size > 0 },
    ]);
    const dialog = form.closest("dialog") as HTMLDialogElement;
    const apply = dialog.querySelector(".dialog-actions button:last-child") as HTMLButtonElement;
    const all = form.querySelector("[data-all]") as HTMLInputElement;
    const controls = plan.pages.map((page) => {
        const item = form.querySelector(`li[data-page="${CSS.escape(page.id)}"]`) as HTMLElement;
        return {
            page,
            item,
            check: item.querySelector("[data-select]") as HTMLInputElement,
            actions: item.querySelector(".removal-row") as HTMLElement,
        };
    });
    const idsIn = (group: Element) =>
        [...group.querySelectorAll<HTMLInputElement>("input[data-select]")].map(
            (input) => input.value,
        );
    const marks = (input: HTMLInputElement, ids: string[]) => {
        const count = ids.filter((id) => selected.has(id)).length;
        input.checked = count === ids.length;
        input.indeterminate = count > 0 && count < ids.length;
    };
    const modeState = (group: Element, files: string[]) => {
        const count = files.filter((file) => deleteFiles.has(file)).length;
        for (const button of group.querySelectorAll<HTMLButtonElement>(
            ":scope > .removal-modes > button",
        )) {
            const fileMode = button.dataset.mode === "file";
            button.disabled = fileMode && !files.length;
            const active = fileMode ? count > 0 && count === files.length : count === 0;
            button.setAttribute(
                "aria-pressed",
                count && count !== files.length ? "mixed" : String(active),
            );
        }
    };
    const checkedFiles = () => {
        const retained = new Set(
            plan.pages.filter((page) => !selected.has(page.id)).flatMap((page) => page.files),
        );
        return [...deleteFiles].filter((file) => !retained.has(file));
    };
    const sync = () => {
        marks(
            all,
            plan.pages.map((page) => page.id),
        );
        modeState(all.closest(".removal-all") as HTMLElement, plan.branch.files);
        for (const { page, item, check, actions } of controls) {
            marks(check, idsIn(item));
            modeState(actions, page.files);
            const sources = item.querySelector<HTMLDetailsElement>(":scope > details");
            if (sources) {
                sources.hidden =
                    !selected.has(page.id) ||
                    (!page.files.some((file) => deleteFiles.has(file)) && !sources.open);
                for (const input of sources.querySelectorAll<HTMLInputElement>("input"))
                    input.checked = deleteFiles.has(input.value);
            }
        }
        apply.disabled = selected.size === 0;
    };
    form.onchange = (event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement)) return;
        if (input.hasAttribute("data-source")) {
            if (input.checked) deleteFiles.add(input.value);
            else deleteFiles.delete(input.value);
        } else {
            for (const id of idsIn(input.closest("li") ?? form)) {
                if (input.checked) selected.add(id);
                else selected.delete(id);
            }
        }
        sync();
    };
    form.onclick = (event) => {
        const button =
            event.target instanceof Element &&
            event.target.closest<HTMLButtonElement>("button[data-mode]");
        if (!button) return;
        const page = plan.pages.find(
            (page) => page.id === button.closest<HTMLElement>("li[data-page]")?.dataset.page,
        );
        for (const file of page ? page.files : plan.branch.files) {
            if (button.dataset.mode === "file") deleteFiles.add(file);
            else deleteFiles.delete(file);
        }
        sync();
    };
    sync();
    if ((await answer) !== "review") return;
    const pages = plan.pages.filter((page) => selected.has(page.id));
    const files = checkedFiles();
    return {
        scope: {
            ids: pages.flatMap((page) => page.ids),
            paths: pages.flatMap((page) => page.paths),
            files,
        },
        input: {
            revision: plan.structure,
            selected: [...selected],
            files,
        },
    };
}

function confirmRemoval({ summary }: RemovalReview, signal?: AbortSignal): Promise<string> {
    const content = document.createElement("div");
    content.className = "removal-summary";
    const paths = (items: string[]) => items.map((path) => `<code>${escapeHtml(path)}</code>`);
    const group = (key: string, label: string, items: string[]) => {
        const caption = `<span>${escapeHtml(t(label))}</span><strong>${escapeHtml(t("{count}", { count: items.length }))}</strong>`;
        return items.length
            ? `<details data-summary="${key}"><summary class="removal-stat">${caption}</summary><ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul></details>`
            : `<div data-summary="${key}" class="removal-stat">${caption}</div>`;
    };
    content.innerHTML = [
        `<section aria-label="${escapeHtml(t("File deletions"))}">${group("files", "File deletions", paths(summary.files.paths))}
        <div class="removal-subtotal">${group("uncommittedChanges", "Uncommitted changes", paths(summary.files.uncommittedChanges.paths))}</div></section>`,
        group(
            "references",
            "Reference removals",
            summary.references.entries.map(
                (entry) =>
                    `<span>${escapeHtml(entry.title)}</span> <code>${escapeHtml(entry.path)}</code>`,
            ),
        ),
        summary.referencedBy.count
            ? group("referencedBy", "Affected referring pages", paths(summary.referencedBy.paths))
            : "",
    ].join("");
    return showDialog(
        t("Confirm deletion"),
        content,
        [
            { value: "back", label: t("Back") },
            { value: "", label: t("Cancel") },
            { value: "apply", label: t("Delete"), danger: true },
        ],
        signal,
    );
}

async function requestRemoval<T>(
    workspace: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
): Promise<T> {
    const response = await workspaceFetch(
        "/api/delete",
        {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(input),
            signal,
        },
        workspace,
    );
    const result = await response.json();
    if (!response.ok) throw new Error(t(result.error ?? String(response.status)));
    return result;
}

export async function deleteWebMcpDocument(
    workspace: string,
    id: string,
    force: boolean,
    signal: AbortSignal,
) {
    const plan = await requestRemoval<RemovalPreview>(workspace, { id, preview: true }, signal);
    if (plan.hasChildren) throw new Error("This page has children.");
    if (
        sidebarWindow.__docsBeforeRemoval &&
        !(await sidebarWindow.__docsBeforeRemoval(plan.entry, workspace))
    )
        throw new Error("Deletion cancelled.");
    const selection = { id, selected: [id], files: "delete", force };
    const review = await requestRemoval<RemovalReview>(
        workspace,
        { ...selection, revision: plan.structure, preview: true },
        signal,
    );
    if (review.summary.referencedBy.count && !force)
        throw new Error("Other pages reference this document. Set force to review the deletion.");
    if ((await confirmRemoval(review, signal)) !== "apply") throw new Error("Deletion cancelled.");
    signal.throwIfAborted();
    const result = await requestRemoval<RemovalResult>(
        workspace,
        { ...selection, revision: review.revision, confirmation: review.confirmation },
        signal,
    );
    await sidebarWindow.__docsAfterRemoval?.(result, workspace);
    document.dispatchEvent(new Event("docs:files-changed"));
    return { parent: result.parent, danglingRefs: result.danglingRefs };
}

export const mountSidebarRemoval = (): void => {
    let busy = false;
    document.addEventListener("docs:remove-sidebar-entry", async (event) => {
        const item = (event as CustomEvent<HTMLElement>).detail;
        const id = item?.dataset.docId;
        const workspace = workspaceId();
        if (
            !id ||
            busy ||
            document.body.dataset.versionReadOnly === "true" ||
            workspaceConnection(workspace)?.readOnly
        )
            return;
        busy = true;
        const request = <T>(input: Record<string, unknown>) =>
            requestRemoval<T>(workspace, { id, ...input });
        try {
            const plan: RemovalPreview = await request({ preview: true });
            if (!item.isConnected || workspace !== workspaceId()) return;
            const title = item.querySelector(":scope > .nav-row > a")?.textContent?.trim() ?? id;
            const selected = new Set([id]);
            const deleteFiles = new Set<string>();
            let choice: Awaited<ReturnType<typeof chooseRemoval>>;
            let review: RemovalReview;
            for (;;) {
                choice = await chooseRemoval(title, plan, selected, deleteFiles);
                if (!choice || workspace !== workspaceId()) return;
                if (
                    sidebarWindow.__docsBeforeRemoval &&
                    !(await sidebarWindow.__docsBeforeRemoval(choice.scope, workspace))
                )
                    return;
                if (workspace !== workspaceId()) return;
                review = await request({ ...choice.input, preview: true });
                if (workspace !== workspaceId()) return;
                if (
                    !review.summary?.files?.uncommittedChanges ||
                    typeof review.confirmation !== "string"
                )
                    throw new Error(t("This workspace does not support deletion review."));
                const answer = await confirmRemoval(review);
                if (workspace !== workspaceId() || (answer !== "back" && answer !== "apply"))
                    return;
                if (answer === "apply") break;
            }
            const result: RemovalResult = await request({
                ...choice.input,
                revision: review.revision,
                confirmation: review.confirmation,
            });
            if (sidebarWindow.__docsAfterRemoval)
                await sidebarWindow.__docsAfterRemoval(result, workspace);
            else if (workspace === workspaceId()) {
                const current = workspacePath(workspacePage().pathname);
                const next = result.removed.paths.includes(current)
                    ? result.path
                    : result.moved[current];
                if (next) {
                    const response = await workspaceFetch(
                        `/api/page?route=${encodeURIComponent(next)}`,
                        undefined,
                        workspace,
                    );
                    const data = await response.json();
                    const main = document.querySelector("main");
                    if (!response.ok || !main) throw new Error(t("Failed to load pane"));
                    main.innerHTML = data.html;
                    document.title = data.title;
                    history.replaceState(
                        null,
                        "",
                        applicationHref(clientPath(next) + workspacePage().search),
                    );
                    if (next === "/_manifest")
                        (await import("./manifest-ui.js")).mountManifest(
                            main.querySelector("#manifest-manager"),
                            workspace,
                        );
                    applyUiLanguage();
                }
                await sidebarWindow.__docsRefreshSidebar?.();
            }
            document.dispatchEvent(new Event("docs:files-changed"));
        } catch (cause) {
            await showNotice(cause instanceof Error ? cause.message : String(cause));
        } finally {
            busy = false;
        }
    });
};
