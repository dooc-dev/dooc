import { isManifestFile } from "../../engine/src/core/content-metadata.js";
import { element, gitIcon } from "./git-controls.js";
import { t } from "./i18n.js";
import type { IssueKind, PageIssue } from "./page-issues.js";

interface IssueContext {
    workspace: string;
    language: string;
    file: string;
    active: PageIssue[];
    unmerged: string[];
    review?: Map<string, number>;
}

const types = [
    ["conflict", "Conflicts", "Conflict"],
    ["reference", "Reference errors", "Reference errors"],
    ["validation", "Validation errors", "Validation errors"],
] as const;

type Counts = Record<IssueKind, number>;

function showIssues(rows: Map<HTMLElement, Counts>, descendants: boolean) {
    const selector = descendants
        ? ".nav-descendant-issues"
        : ".nav-issues:not(.nav-descendant-issues)";
    for (const badge of document.querySelectorAll<HTMLElement>(`#sidebar ${selector}`)) {
        if (!badge.parentElement || !rows.has(badge.parentElement)) badge.remove();
    }
    for (const [row, counts] of rows) {
        const visible = types.filter(([kind]) => counts[kind]);
        const first = visible[0];
        if (!first) continue;
        const lines = visible.map(([kind, key]) =>
            t("{type} · {count}", { type: t(key), count: counts[kind] }),
        );
        if (descendants) lines.unshift(t("Issues in subpages"));
        const label = lines.join("\n");
        const badge =
            row.querySelector<HTMLElement>(`:scope > ${selector}`) ?? element("span", "nav-issues");
        if (badge.getAttribute("aria-label") === label) continue;
        // The disclosure is the keyboard target for the subpage summary.
        badge.tabIndex = descendants ? -1 : 0;
        badge.setAttribute("role", "img");
        badge.setAttribute("aria-label", label);
        const symbol = gitIcon(visible.length > 1 ? "Multiple issues" : first[2]);
        symbol.dataset.issue = visible.length > 1 ? "mixed" : first[0];
        badge.replaceChildren(symbol);
        if (!badge.isConnected) {
            if (descendants) badge.classList.add("nav-descendant-issues");
            if (row.id === "sidebar-head" && !descendants)
                row.querySelector(":scope > a")?.after(badge);
            else row.insertBefore(badge, row.querySelector(":scope > .nav-tree-toggle"));
        }
    }
}

function render(
    context: IssueContext,
    saved: Map<string, PageIssue[]>,
    sources: Map<string, HTMLElement>,
) {
    const head = document.getElementById("sidebar-head");
    if (!head) return;
    const filesRow = document.querySelector<HTMLElement>("#nav-files .nav-row");
    const pages = new Map(saved);
    pages.set(context.file, context.active);
    const unmerged = new Set(context.unmerged);
    const files = new Set([...pages.keys(), ...unmerged, ...(context.review?.keys() ?? [])]);
    const direct = new Map<HTMLElement, Counts>();
    const descendants = new Map<HTMLElement, Counts>();
    for (const file of files) {
        const issues = pages.get(file) ?? [];
        const conflicts = context.review?.get(file) ?? (unmerged.has(file) ? 1 : 0);
        if (!issues.length && !conflicts) continue;
        const item = sources.get(file);
        const row: HTMLElement | null =
            item?.id === "nav-docs"
                ? head
                : item
                  ? item.querySelector<HTMLElement>(":scope > .nav-row")
                  : isManifestFile(file)
                    ? document.querySelector<HTMLElement>("#nav-manifest .nav-row")
                    : filesRow;
        if (!row) continue;
        const counts: Counts = { conflict: 0, reference: 0, validation: 0 };
        for (const { kind } of issues) counts[kind]++;
        counts.conflict = row === filesRow ? 0 : Math.max(conflicts, counts.conflict);
        if (!counts.conflict && !counts.reference && !counts.validation) continue;
        const add = (rows: Map<HTMLElement, Counts>, target: HTMLElement) => {
            const totals = rows.get(target) ?? { conflict: 0, reference: 0, validation: 0 };
            for (const [kind] of types) totals[kind] += counts[kind];
            rows.set(target, totals);
        };
        add(direct, row);
        if (!item || row === head) continue;
        for (
            let parent = item.parentElement?.closest(".nav-item");
            parent;
            parent = parent.parentElement?.closest(".nav-item")
        ) {
            const ancestor = parent.querySelector<HTMLElement>(":scope > .nav-row");
            if (ancestor) add(descendants, ancestor);
        }
        add(descendants, head);
    }
    showIssues(direct, false);
    showIssues(descendants, true);
}

export function mountSidebarIssues(
    context: () => IssueContext,
    request: (url: string, init: RequestInit) => Promise<Response>,
) {
    let scope = "";
    let sources: Map<string, HTMLElement> | undefined;
    let saved = new Map<string, PageIssue[]>();
    let scan: AbortController | undefined;
    let timer = 0;
    let frame = 0;
    const refresh = () => {
        clearTimeout(timer);
        scan?.abort();
        timer = window.setTimeout(async () => {
            const controller = new AbortController();
            scan = controller;
            try {
                const response = await request("/api/editor-issues", { signal: controller.signal });
                if (!response.ok) return;
                const pages: Record<string, PageIssue[]> = await response.json();
                if (controller.signal.aborted) return;
                saved = new Map(Object.entries(pages));
                update();
            } catch {
                // Active editor diagnostics still work while the workspace is offline.
            }
        }, 750);
    };
    const update = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            const current = context();
            const key = JSON.stringify([current.workspace, current.language]);
            if (scope !== key) {
                scope = key;
                saved.clear();
                refresh();
            }
            if (!sources) {
                sources = new Map();
                for (const item of document.querySelectorAll<HTMLElement>(
                    "#nav-docs[data-source-file], #nav-docs .nav-item[data-source-file]",
                )) {
                    const file = item.dataset.sourceFile;
                    if (file && !sources.has(file)) sources.set(file, item);
                }
            }
            render(current, saved, sources);
        });
    };
    const groups = document.getElementById("nav-groups");
    if (groups)
        new MutationObserver((changes) => {
            if (
                changes.some(
                    ({ target, type }) =>
                        type === "attributes" ||
                        (target instanceof Element &&
                            target.matches("#nav-groups, .nav-list, .nav-item")),
                )
            ) {
                sources = undefined;
                update();
            }
        }).observe(groups, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["data-source-file"],
        });
    document.addEventListener("docs:ui-language", update);
    update();
    return { update, refresh };
}
