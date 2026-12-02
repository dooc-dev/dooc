import { FILE_HEADERS_ONLY, formatPatch } from "diff";
import {
    type DiffSnapshot,
    type DocumentDiff,
    readDocumentComparison,
} from "../../engine/src/compiler/document-diff.js";
import { escapeHtml as esc } from "../../engine/src/core/escape-html.js";
import {
    compareSidebar,
    type ReviewPage,
    type ReviewRow,
} from "../../workspace/src/document-diff-tree.js";
import {
    breadcrumb,
    changedLines,
    pageContent,
    removedLines,
    reviewImage,
} from "./document-diff-page.js";
import { DOCUMENT_DIFF_CSS } from "./document-diff-style.js";
import { translate } from "./i18n.js";
import { DOCS_ICON, readerIcon, readerNavLink } from "./reader-parts.js";

type Change = DocumentDiff["changes"][number];
const endpointLabel = (end: DocumentDiff["from"]) =>
    `${end.selector} (${end.version && end.version !== end.selector ? `${end.version}, ` : ""}${end.revision === "current" ? `saved ${end.contentHash.slice(0, 12)}` : end.revision.slice(0, 12)})`;
const pathLabel = (change: Change) =>
    change.kind === "renamed"
        ? `${change.fromPath} → ${change.toPath}`
        : (change.toPath ?? change.fromPath ?? "");

const metadata = (change: Change): string[] => {
    const lines = [];
    if (change.binary)
        lines.push(`Binary content omitted (${change.beforeBytes} → ${change.afterBytes} bytes).`);
    if (change.beforeMode && change.afterMode && change.beforeMode !== change.afterMode)
        lines.push(`Mode ${change.beforeMode} → ${change.afterMode}`);
    if (change.beforeLink !== change.afterLink)
        lines.push(`Symlink ${change.beforeLink ?? "(none)"} → ${change.afterLink ?? "(none)"}`);
    return lines;
};

export const diffText = (report: DocumentDiff, color: boolean): string => {
    const sections = report.changes.map((change) => {
        const lines = [`${change.kind} ${pathLabel(change)}`, ...metadata(change)];
        if (change.hunks.length) {
            const patch = formatPatch(
                {
                    oldFileName: change.fromPath ?? "/dev/null",
                    newFileName: change.toPath ?? "/dev/null",
                    oldHeader: undefined,
                    newHeader: undefined,
                    // formatPatch adjusts line numbers in place for empty sides.
                    hunks: change.hunks.map((hunk) => ({ ...hunk })),
                },
                FILE_HEADERS_ONLY,
            );
            lines.push(patch.slice(0, -1));
        }
        return lines.join("\n");
    });
    const text = `${report.scope.manifest}: ${endpointLabel(report.from)} → ${endpointLabel(report.to)}\n\n${sections.join("\n\n") || "No changes."}\n`;
    if (!color) return text;
    return text.replace(
        /^[+-].*$/gm,
        (line) => `\x1b[${line.startsWith("+") ? 32 : 31}m${line}\x1b[0m`,
    );
};

export const diffView = (value: unknown = "only"): "only" | "all" => {
    if (value === "only" || value === "all") return value;
    throw new Error("Expected diff view only or all");
};

const labels = {
    unchanged: "Unchanged",
    added: "Added",
    modified: "Modified",
    deleted: "Deleted",
    "moved-from": "Moved from here",
    "moved-to": "Moved here",
};
const marks = {
    unchanged: "",
    added: "+",
    modified: "~",
    deleted: "−",
    "moved-from": "↗",
    "moved-to": "↳",
};
const flatten = (row: ReviewRow): ReviewRow[] => [row, ...row.children.flatMap(flatten)];
const location = (page: ReviewPage) =>
    page.parent
        ? `${breadcrumb(page)} (#${page.parent.children.indexOf(page) + 1})`
        : breadcrumb(page);

export const diffHtml = (
    report: DocumentDiff,
    before: DiffSnapshot,
    after: DiffSnapshot,
    view: "only" | "all" = "only",
    language = after.manifest.defaultLang ?? "en",
    theme?: unknown,
): string => {
    const t = (key: string) => esc(translate(language, key));
    const root = compareSidebar(before, after);
    const rows = flatten(root).filter(
        (row) => view === "all" || (!row.previousLocation && row.status !== "unchanged"),
    );
    const ids = new Map(rows.map((row, i) => [row, `page-${i + 1}`]));
    const oldPages = new Map<ReviewPage, string>();
    const newPages = new Map<ReviewPage, string>();
    const oldFiles = new Map<string, string>();
    const newFiles = new Map<string, string>();
    for (const [row, id] of ids) {
        if (row.old && (!oldPages.has(row.old) || row.previousLocation)) oldPages.set(row.old, id);
        if (row.current && !row.previousLocation) newPages.set(row.current, id);
    }
    for (const [page, id] of oldPages)
        if (page.file) oldFiles.set(page.file, view === "all" ? id : `${id}-before`);
    for (const [page, id] of newPages)
        if (page.file) newFiles.set(page.file, view === "all" ? id : `${id}-after`);
    const changes = new Map(
        report.changes.flatMap((change) =>
            [change.fromPath, change.toPath].flatMap((path) =>
                path ? [[path, change] as const] : [],
            ),
        ),
    );
    const initial = rows.find((row) => row.status !== "unchanged" && !row.previousLocation) ?? root;
    const state = (row: ReviewRow) => `<span class="state">${t(labels[row.status])}</span>`;
    const nav = (row: ReviewRow, depth: number): string => {
        const page = row.page;
        const snapshot = row.previousLocation || !row.current ? before : after;
        const icon =
            (page.icon && reviewImage(page.icon, snapshot, "", "nav-icon doc-icon")) || DOCS_ICON;
        const id = ids.get(row);
        if (!id) return "";
        const label = t(labels[row.status]);
        const mark = marks[row.status]
            ? `<span class="state" role="img" aria-label="${label}" title="${label}">${marks[row.status]}</span>`
            : "";
        const link = readerNavLink(
            page.sidebarTitle ?? page.title,
            `#${id}`,
            icon,
            Math.max(0, depth),
        );
        const attrs = `class="nav-row" id="nav-${id}" data-state="${row.status}"`;
        const children = row.children.map((child) => nav(child, depth + 1)).join("");
        if (depth < 0)
            return `<nav id="sidebar" aria-label="${t("Contents")}"><div id="sidebar-head"><div ${attrs}>${link}${mark}</div></div><div id="nav-groups"><div class="nav-list nav-root">${children}</div></div></nav>`;
        if (!children) return `<div class="nav-item"><div ${attrs}>${link}${mark}</div></div>`;
        return `<details class="nav-item open" open><summary ${attrs}>${link}${mark}<span class="nav-tree-toggle" aria-hidden="true">${readerIcon('<path d="m8 5 5 5-5 5"/>', 14)}</span></summary><div class="nav-list nav-tree" style="--nav-depth:${depth + 2}">${children}</div></details>`;
    };
    const side = (row: ReviewRow, id: string, beforeSide: boolean) => {
        const page = beforeSide ? row.old : row.current;
        const other = beforeSide ? row.current : row.old;
        const side = beforeSide ? "before" : "after";
        const sideId = `${id}-${side}`;
        const name =
            page &&
            (row.relocated || (other && breadcrumb(other) !== breadcrumb(page))
                ? location(page)
                : (page.file ?? page.reference));
        const snapshot = beforeSide ? before : after;
        const iconChanged =
            page?.icon && (page.icon !== other?.icon || page.iconHash !== other.iconHash);
        const icon = iconChanged
            ? reviewImage(page.icon ?? "", snapshot, page.icon ?? "", "doc-icon")
            : "";
        const renamed =
            page &&
            other &&
            page.title !== other.title &&
            page.sidebarTitle &&
            page.sidebarTitle !== page.title;
        const head = `<div class="side-head">${t(beforeSide ? "Before" : "After")}${icon}${name ? `<small>${esc(name)}</small>` : ""}${renamed ? `<small>${esc(page.title)}</small>` : ""}</div>`;
        const content = page
            ? pageContent(
                  page,
                  snapshot,
                  beforeSide ? oldPages : newPages,
                  beforeSide ? oldFiles : newFiles,
                  sideId,
                  t,
                  changedLines(page, other, changes.get(page.file ?? ""), beforeSide),
                  true,
              )
            : `<p class="empty">${t(beforeSide ? "Absent before this change." : "Absent after this change.")}</p>`;
        return `<section class="side ${side}" id="${sideId}" aria-label="${t(beforeSide ? "Before" : "After")}">${head}${content}</section>`;
    };
    const articles = [...ids].map(([row, id]) => {
        const page = row.page;
        const path = page.parent ? `<p class="path">${esc(breadcrumb(page.parent))}</p>` : "";
        const title = `<h2>${esc(page.sidebarTitle ?? page.title)}</h2>`;
        let body: string;
        if (view === "all") {
            const isOld = row.previousLocation || !row.current;
            const counterpart = row.previousLocation ? row.current : row.old;
            const target =
                counterpart && (row.previousLocation ? newPages : oldPages).get(counterpart);
            const jump =
                counterpart && target && target !== id
                    ? `<p class="location"><a href="#${target}">${t(row.previousLocation ? "New location" : "Previous location")} · ${esc(location(counterpart))}</a></p>`
                    : "";
            body =
                jump +
                pageContent(
                    page,
                    isOld ? before : after,
                    isOld ? oldPages : newPages,
                    isOld ? oldFiles : newFiles,
                    id,
                    t,
                    changedLines(
                        page,
                        isOld ? row.current : row.old,
                        changes.get(page.file ?? ""),
                        isOld,
                    ),
                    false,
                    !isOld && row.old?.file === page.file
                        ? removedLines(changes.get(page.file ?? ""))
                        : undefined,
                );
        } else {
            body = `<div class="pair">${side(row, id, true)}${side(row, id, false)}</div>`;
        }
        return `<section class="page${row === initial ? " initial" : ""}" id="${id}" data-state="${row.status}" tabindex="-1">${path}<header class="page-head">${title}${state(row)}</header>${body}</section>`;
    });
    const book = root.page.sidebarTitle ?? root.page.title;
    const controls = `<div class="switch" role="group" aria-label="${t("Page view")}">${["Preview", "Native"].map((mode) => `<label><input type="radio" name="representation" value="${mode.toLowerCase()}"${mode === "Preview" ? " checked" : ""}>${t(mode)}</label>`).join("")}</div>`;
    const palette =
        theme === "light" || theme === "dark"
            ? theme
            : after.manifest.themes?.length === 1
              ? after.manifest.themes[0]
              : "auto";
    const accent = after.manifest.accentColor;
    const empty = `<p class="empty">${t("No changes.")}</p>`;
    const quiet = view === "all" && rows.every((row) => row.status === "unchanged");
    const selected =
        view === "all"
            ? [...ids]
                  .map(
                      ([, id]) =>
                          `body:has(#${id}:target) #nav-${id},body:has(#${id} :target) #nav-${id}`,
                  )
                  .concat(`body:not(:has(main :target)) #nav-${ids.get(initial)}`)
                  .join(",") +
              "{background:var(--c-raised);box-shadow:inset 2px 0 var(--c-fg-muted)}"
            : "";
    return `<!doctype html><html lang="${esc(language)}" data-theme="${palette}"${accent ? ` style="--project-accent:${esc(accent)}"` : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="dooc-comparison" content="${esc(report.comparisonId)}"><title>${esc(book)}</title><style>${DOCUMENT_DIFF_CSS}\n${selected}</style></head><body class="${view}">${view === "all" ? nav(root, -1) : ""}
<main>${articles.length ? `<header class="report-tools">${controls}</header>` : ""}${quiet ? empty : ""}${articles.join("") || empty}</main></body></html>\n`;
};

export const gitDiffHtml = async (
    root: string,
    head: string,
    versions: { openCommit(revision: string): Promise<string>; close(): void },
    { view, language, theme }: { view?: unknown; language?: unknown; theme?: unknown },
): Promise<string> => {
    try {
        if (!head) throw new Error("Create the first commit to compare saved files.");
        const mode = diffView(view);
        const { report, before, after } = await readDocumentComparison(
            root,
            { selector: "git:HEAD", revision: head },
            { selector: "current", revision: "current" },
            versions.openCommit,
        );
        return diffHtml(
            report,
            before,
            after,
            mode,
            typeof language === "string" ? language : undefined,
            theme,
        );
    } finally {
        versions.close();
    }
};
