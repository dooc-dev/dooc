import { FILE_HEADERS_ONLY, formatPatch } from "diff";
import {
    type DiffSnapshot,
    type DocumentDiff,
    readDocumentComparison,
} from "../../engine/src/compiler/document-diff.js";
import { webLanguage } from "../../engine/src/compiler/language-codes.js";
import { escapeHtml as esc } from "../../engine/src/core/escape-html.js";
import {
    compareSidebar,
    type ReviewPage,
    type ReviewRow,
} from "../../workspace/src/document-diff-tree.js";
import { fileIcon, reviewFiles } from "./document-diff-files.js";
import { pageChanges, pageContent } from "./document-diff-page.js";
import {
    breadcrumb,
    hasSourceSwitch,
    pageIcon,
    readerEmbed,
    readerPath,
    representation,
    reviewImage,
    reviewSide,
    type Translate,
    versions,
} from "./document-diff-reader.js";
import { DOCUMENT_DIFF_CSS } from "./document-diff-style.js";
import { translate } from "./i18n.js";
import { DISCLOSURE_ICON, readerIcon, readerNavLink } from "./reader-parts.js";

type Change = DocumentDiff["changes"][number];
type PagePair = Pick<ReviewRow, "old" | "current">;
const hasPairSwitch = ({ old, current }: PagePair) =>
    [old, current].some((page) => page && hasSourceSwitch(page));
const endpointLabel = (end: DocumentDiff["from"]) =>
    `${end.selector} (${end.version && end.version !== end.selector ? `${end.version}, ` : ""}${end.revision === "current" ? `saved ${end.contentHash.slice(0, 12)}` : end.revision.slice(0, 12)})`;
const filePath = (from?: string | null, to?: string | null) =>
    from && to && from !== to ? `${from} → ${to}` : (to ?? from ?? "");
const pathLabel = (change: Change) => filePath(change.fromPath, change.toPath);

const metadata = (change: Change, format: "text" | "html"): string[] => {
    const lines = [];
    if (change.binary)
        lines.push(
            format === "html"
                ? `${change.beforeBytes} B → ${change.afterBytes} B`
                : `Binary content omitted (${change.beforeBytes} → ${change.afterBytes} bytes).`,
        );
    if (change.beforeMode && change.afterMode && change.beforeMode !== change.afterMode)
        lines.push(`Mode ${change.beforeMode} → ${change.afterMode}`);
    if (change.beforeLink !== change.afterLink)
        lines.push(`Symlink ${change.beforeLink ?? "(none)"} → ${change.afterLink ?? "(none)"}`);
    return lines;
};

export const diffText = (report: DocumentDiff, color: boolean): string => {
    const sections = report.changes.map((change) => {
        const lines = [`${change.kind} ${pathLabel(change)}`, ...metadata(change, "text")];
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

const gitIcon = readerIcon(
    '<circle cx="5" cy="4" r="2"/><circle cx="5" cy="16" r="2"/><circle cx="15" cy="5" r="2"/><path d="M5 6v8m10-7c0 7-10 2-10 7"/>',
);
const statuses: Record<string, string> = {
    modified: "Updated",
    added: "Created",
    deleted: "Deleted",
    renamed: "Renamed",
};

const lineCounts = (change: Change, t: Translate) => {
    let added = 0;
    let deleted = 0;
    for (const hunk of change.hunks)
        for (const line of hunk.lines) {
            if (line.startsWith("+")) added++;
            if (line.startsWith("-")) deleted++;
        }
    if (!added && !deleted) return "";
    return `<span class="line-counts"><span title="${t("Lines added")}">+${added}</span><span title="${t("Lines deleted")}">−${deleted}</span></span>`;
};

const reportHeader = (report: DocumentDiff, targets: Map<Change, string>, t: Translate) => {
    const revision = (end: DocumentDiff["from"]) => {
        const label =
            end.revision === "current"
                ? t("Saved files")
                : esc(end.version ?? end.revision.slice(0, 8));
        return `<span title="${esc(endpointLabel(end))}">${label}</span>`;
    };
    const counts = Object.entries(statuses)
        .map(([kind, label]) => {
            const count = report.changes.filter((change) => change.kind === kind).length;
            return count ? `<span data-state="${kind}"><b>${label}</b> ${count}</span>` : "";
        })
        .join("");
    const files = report.changes
        .map((change) => {
            const details = metadata(change, "html")
                .map((text) => `<small>${esc(text)}</small>`)
                .join("");
            return `<a href="#${targets.get(change)}" data-state="${change.kind}"><b>${statuses[change.kind]}</b><code>${esc(pathLabel(change))}</code>${details}${lineCounts(change, t)}</a>`;
        })
        .join("");
    return `<header class="report-tools"><div class="revisions"><h1>${gitIcon}${t("Character diff")}</h1><small>${revision(report.from)} <span aria-hidden="true">→</span> ${revision(report.to)}</small></div>${files ? `<details class="inventory"><summary><span>${report.changes.length} ${t("Files")}</span>${counts}${readerIcon('<path d="m4 8 6 6 6-6"/>', 15)}</summary><div class="inventory-list">${files}</div></details>` : ""}</header>`;
};

const expandControl = (id: string, t: Translate) => {
    const open = readerIcon('<path d="M4 8V4h4m4 0h4v4m0 4v4h-4m-4 0H4v-4"/>', 16);
    const close = readerIcon('<path d="M8 4v4H4m12 0h-4V4m0 12v-4h4M4 12h4v4"/>', 16);
    return `<label class="expand"><input id="expand-${id}" type="checkbox" value="full" aria-label="${t("Expand card")}"><span title="${t("Expand card")}">${open}</span><span title="${t("Collapse card")}">${close}</span></label>`;
};

const groupPages = (
    all: ReviewRow[],
    ids: Map<ReviewRow, string>,
    render: (row: ReviewRow) => string,
) => {
    const parents = new Map(
        all.flatMap((row) => row.children.map((child) => [child, row] as const)),
    );
    const groups = new Map<ReviewRow | undefined, ReviewRow[]>();
    for (const row of ids.keys()) {
        const parent = parents.get(row);
        const siblings = groups.get(parent) ?? [];
        siblings.push(row);
        groups.set(parent, siblings);
    }
    return [...groups.values()]
        .map((rows) => `<div class="page-group">${rows.map(render).join("")}</div>`)
        .join("");
};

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
    const all = flatten(root);
    const rows = all.filter(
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
    const manifest = changes.get(report.scope.manifest);
    const targets = new Map<Change, string>();
    const pageFiles: Change[] = [];
    const otherFiles: Change[] = manifest ? [manifest] : [];
    for (const change of report.changes) {
        if (change === manifest) continue;
        const target =
            (change.toPath && newFiles.get(change.toPath)) ||
            (change.fromPath && oldFiles.get(change.fromPath));
        if (target) {
            targets.set(change, target.replace(/-(before|after)$/, ""));
            pageFiles.push(change);
        } else otherFiles.push(change);
    }
    const left = reviewSide(before, after, oldPages, oldFiles);
    const right = reviewSide(after, before, newPages, newFiles);
    const files = reviewFiles(otherFiles, all, left, right, t);
    const config = files.find((item) => item.change === manifest);
    const direct = files.filter((item) => item !== config && item.direct);
    const indirect = files.filter((item) => item !== config && !item.direct);
    const inventory = [
        ...(manifest ? [manifest] : []),
        ...pageFiles,
        ...direct.map((item) => item.change),
        ...indirect.map((item) => item.change),
    ];
    for (const { id, change } of files) {
        targets.set(change, id);
        if (change.fromPath) oldFiles.set(change.fromPath, id);
        if (change.toPath) newFiles.set(change.toPath, id);
    }
    const first = rows.find((row) => row.status !== "unchanged" && !row.previousLocation);
    const initial =
        config?.id ??
        (first && ids.get(first)) ??
        direct[0]?.id ??
        indirect[0]?.id ??
        ids.get(root);
    const fileNav = ({ page, id, change }: (typeof files)[number]) =>
        `<div class="nav-row" id="nav-${id}" data-state="${change.kind}">${readerNavLink(page.title, `#${id}`, fileIcon, 0)}</div>`;
    const directTitle = t("Directly referenced files");
    const indirectTitle = t("Files without a direct reference");
    const fileGroup = (title: string, items: typeof files) =>
        items.length
            ? `<div class="files-nav"><h3>${title}</h3>${items.map(fileNav).join("")}</div>`
            : "";
    const nav = (row: ReviewRow, depth: number): string => {
        const page = row.page;
        const snapshot = row.previousLocation || !row.current ? before : after;
        const icon = pageIcon(page, snapshot);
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
            return `<nav id="sidebar" aria-label="${t("Contents")}"><div id="sidebar-head"><div ${attrs}>${link}${mark}</div></div><div id="nav-groups">${config ? fileNav(config) : ""}<div class="nav-list nav-root">${children}</div>${fileGroup(directTitle, direct)}${fileGroup(indirectTitle, indirect)}</div></nav>`;
        if (!children) return `<div class="nav-item"><div ${attrs}>${link}${mark}</div></div>`;
        return `<details class="nav-item open" open><summary ${attrs}>${link}${mark}<span class="nav-tree-toggle" aria-hidden="true">${DISCLOSURE_ICON}</span></summary><div class="nav-list nav-tree" style="--nav-depth:${depth + 2}">${children}</div></details>`;
    };
    const side = (row: PagePair, id: string, beforeSide: boolean, showLocation = false) => {
        const page = beforeSide ? row.old : row.current;
        const other = beforeSide ? row.current : row.old;
        const side = beforeSide ? "before" : "after";
        const sideId = `${id}-${side}`;
        const name = showLocation && page ? location(page) : "";
        const snapshot = beforeSide ? before : after;
        const iconChanged =
            other && page?.icon && (page.icon !== other.icon || page.iconHash !== other.iconHash);
        const icon = iconChanged
            ? reviewImage(page.icon ?? "", snapshot, page.icon ?? "", "doc-icon")
            : "";
        const renamed =
            page &&
            other &&
            page.title !== other.title &&
            page.sidebarTitle &&
            page.sidebarTitle !== page.title;
        const details =
            icon || name || renamed
                ? `<div class="side-details">${icon}${esc(name)}${renamed ? `<span>${esc(page.title)}</span>` : ""}</div>`
                : "";
        const label = page
            ? t(beforeSide ? "Before" : "After")
            : t(beforeSide ? "Absent before this change." : "Absent after this change.");
        const content = page
            ? pageContent(
                  page,
                  beforeSide ? left : right,
                  sideId,
                  t,
                  pageChanges(page, other, changes.get(page.file ?? ""), beforeSide),
                  true,
              )
            : "";
        return `<section class="side ${side}" id="${sideId}" aria-label="${label}">${details}${content}</section>`;
    };
    const frameHeader = (id: string, title: string, switchable: boolean, expandable: boolean) => {
        const controls =
            (expandable ? expandControl(id, t) : "") + (switchable ? representation(id, t) : "");
        const actions = controls ? `<div class="frame-actions">${controls}</div>` : "";
        return `<header class="page-head"><div class="frame-label">${title}</div>${actions}</header>`;
    };
    const article = (row: ReviewRow) => {
        const id = ids.get(row);
        if (!id) return "";
        const page = row.page;
        const isOld = row.previousLocation || !row.current;
        const snapshot = isOld ? before : after;
        const from = row.old?.file;
        const to = row.current?.file;
        const source =
            view === "only" && from && to && from !== to
                ? `<small class="source-path">${esc(filePath(from, to))}</small>`
                : "";
        const path = esc(breadcrumb(page));
        const title = `<h2 class="path" title="${path}" aria-label="${path}">${readerPath(page, snapshot)}</h2>${source}`;
        let body: string;
        if (view === "all") {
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
                    isOld ? left : right,
                    id,
                    t,
                    pageChanges(
                        page,
                        isOld ? row.current : row.old,
                        changes.get(page.file ?? ""),
                        isOld,
                    ),
                    false,
                    (file, url, label, key, html) => {
                        const change = changes.get(file);
                        if (!change) return html;
                        const old = change.fromPath
                            ? readerEmbed(before, change.fromPath, url, label, after)
                            : "";
                        const current = change.toPath
                            ? readerEmbed(after, change.toPath, url, label, before)
                            : "";
                        const target = targets.get(change);
                        const link = target
                            ? `<a class="file-link" href="#${target}">${fileIcon}${esc(file)}</a>`
                            : "";
                        return link + (versions(key, old, current, t) || html);
                    },
                );
        } else {
            const moved =
                row.relocated ||
                !!(row.old && row.current && breadcrumb(row.old) !== breadcrumb(row.current));
            body = `<div class="pair">${side(row, id, true, moved)}${side(row, id, false, moved)}</div>`;
        }
        const header = frameHeader(
            id,
            title,
            view === "all" ? hasSourceSwitch(page) : hasPairSwitch(row),
            view === "only" && body.includes(" data-context"),
        );
        return `<section class="page${id === initial ? " initial" : ""}" id="${id}" data-state="${row.status}" tabindex="-1">${header}${body}</section>`;
    };
    const articles = view === "all" ? rows.map(article).join("") : groupPages(all, ids, article);
    const resource = (item: (typeof files)[number]) => {
        const { change, id, references, icon } = item;
        const title = `<h2 class="path">${fileIcon}${esc(pathLabel(change))}</h2>`;
        const pair = `<div class="pair">${side(item, id, true)}${side(item, id, false)}</div>`;
        const refs = item.uses
            ? `<div class="reference-pair"><div class="before">${references(true)}</div><div class="after">${references(false)}</div></div>`
            : "";
        const header = frameHeader(
            id,
            title,
            hasPairSwitch(item),
            !!refs || pair.includes(" data-context"),
        );
        return `<section class="page file-card${icon ? " icon" : ""}${id === initial ? " initial" : ""}" id="${id}" data-state="${change.kind}" tabindex="-1">${header}${pair}${refs}</section>`;
    };
    const group = (title: string, content: string) =>
        content && view === "only" ? `<h2 class="files-head">${title}</h2>${content}` : content;
    const comparisons =
        (config ? resource(config) : "") +
        group(directTitle, articles + direct.map(resource).join("")) +
        group(indirectTitle, indirect.map(resource).join(""));
    const book = root.page.sidebarTitle ?? root.page.title;
    const palette =
        theme === "light" || theme === "dark"
            ? theme
            : after.manifest.themes?.length === 1
              ? after.manifest.themes[0]
              : "auto";
    const accent = after.manifest.accentColor;
    const empty = `<p class="empty">${t("No changes.")}</p>`;
    const quiet = !first && !files.length;
    const selected =
        view === "all"
            ? [...ids.values(), ...files.map((item) => item.id)]
                  .map(
                      (id) =>
                          `body:has(#${id}:target) #nav-${id},body:has(#${id} :target) #nav-${id}`,
                  )
                  .concat(`body:not(:has(main :target)) #nav-${initial}`)
                  .join(",") +
              "{background:var(--c-raised);box-shadow:inset 2px 0 var(--c-fg-muted)}"
            : "";
    return `<!doctype html><html lang="${esc(webLanguage(language))}" data-theme="${palette}"${accent ? ` style="--project-accent:${esc(accent)}"` : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="dooc-comparison" content="${esc(report.comparisonId)}"><title>${esc(book)}</title><style>${DOCUMENT_DIFF_CSS}\n${selected}</style></head><body class="${view}">${view === "all" ? nav(root, -1) : ""}
<main>${reportHeader({ ...report, changes: inventory }, targets, t)}${quiet ? empty : ""}${comparisons}</main></body></html>\n`;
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
