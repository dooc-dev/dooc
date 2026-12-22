import { parseContentSource } from "../../engine/src/compiler/code-blocks.js";
import { type DiffSnapshot, diffFileText } from "../../engine/src/compiler/document-diff.js";
import type { FileUse } from "../../engine/src/compiler/export.js";
import { selectTextfileRange } from "../../engine/src/compiler/textfile.js";
import { parseFileEmbed } from "../../engine/src/core/file-embed.js";
import { fileExtension } from "../../engine/src/core/files.js";
import { blocksHtml, emptyCtx, escapeHtml as esc } from "../../engine/src/core/html.js";
import type { ReviewPage } from "../../workspace/src/document-diff-tree.js";
import { DOCS_ICON, readerIcon } from "./reader-parts.js";

export type Translate = (key: string) => string;

export const reviewSide = (
    snapshot: DiffSnapshot,
    other: DiffSnapshot,
    pages: ReadonlyMap<ReviewPage, string>,
    files: ReadonlyMap<string, string>,
) => {
    const embeds = new Map<string, FileUse>();
    for (const use of snapshot.uses ?? [])
        if (use.kind === "embed") embeds.set(`${use.owner}:${use.line}:${use.column}`, use);
    return { snapshot, other, pages, files, embeds, placements: new Map<FileUse, string>() };
};

export type ReviewSide = ReturnType<typeof reviewSide>;

export const reviewImage = (
    file: string,
    snapshot: DiffSnapshot,
    alt: string,
    cls = "",
): string => {
    const data = snapshot.files.get(file)?.data;
    const ext = fileExtension(file);
    if (!data || !["png", "jpeg", "jpg", "gif", "webp", "svg", "avif"].includes(ext)) return "";
    const subtype = ext === "svg" ? "svg+xml" : ext === "jpg" ? "jpeg" : ext;
    return `<img class="${cls}" alt="${esc(alt)}" src="data:image/${subtype};base64,${data.toString("base64")}">`;
};

export const pageIcon = (page: ReviewPage, snapshot: DiffSnapshot) =>
    (page.icon && reviewImage(page.icon, snapshot, "", "nav-icon doc-icon")) || DOCS_ICON;

const ancestors = (page: ReviewPage) => {
    const path = [];
    for (let current: ReviewPage | undefined = page; current; current = current.parent)
        path.unshift(current);
    return path;
};

export const breadcrumb = (page: ReviewPage) =>
    ancestors(page)
        .map((part) => part.sidebarTitle ?? part.title)
        .join(" / ");

const chevron = readerIcon('<path d="m7 4 6 6-6 6"/>', 14);
export const readerPath = (page: ReviewPage, snapshot: DiffSnapshot): string => {
    const parts = ancestors(page).map(
        (part) =>
            `<span class="crumb">${pageIcon(part, snapshot)}<span>${esc(part.sidebarTitle ?? part.title)}</span></span>`,
    );
    if (parts.length < 3) return parts.join(chevron);
    const middle = parts.slice(1, -1).join(chevron);
    return `${parts[0]}${chevron}<span class="path-middle">${middle}</span>${chevron}${parts.at(-1)}`;
};

export const hasSourceSwitch = (page: ReviewPage) =>
    !!page.file && /\.(md|markdown|svg)$/i.test(page.file);

export const representation = (id: string, t: Translate) =>
    `<div class="switch" role="group" aria-label="${t("Page view")}"><label><input type="radio" name="representation-${id}" value="native">${t("Editor")}</label><label><input type="radio" name="representation-${id}" value="preview" checked>${t("Reader")}</label></div>`;

// Reader controls select a snapshot. Embedded viewers only render one input at a time.
export const versions = (id: string, old: string, current: string, t: Translate) => {
    if (!old || !current || old === current) return current || old;
    const option = (before: boolean) => {
        const label = t(before ? "Before" : "After");
        const icon = readerIcon(
            `<rect x="1.75" y="3" width="16.5" height="14" rx="2"/><rect x="${before ? 4 : 11}" y="5" width="5" height="10" rx=".75" fill="currentColor" stroke="none"/>`,
        );
        return `<label title="${label}"><input type="radio" name="snapshot-${id}" aria-label="${label}" value="${before ? "old" : "current"}"${before ? "" : " checked"}>${icon}</label>`;
    };
    return `<div class="versions"><div class="switch" role="group" aria-label="${t("Page view")}">${option(true)}${option(false)}</div><div class="views"><div class="current-version"><div>${current}</div></div><div class="prior-version"><div>${old}</div></div></div></div>`;
};

export const readerEmbed = (
    snapshot: DiffSnapshot,
    file: string,
    url: string | undefined,
    label: string,
    other?: DiffSnapshot,
) => {
    const asset = snapshot.files.get(file);
    if (!asset) return "";
    try {
        const ref = url ? parseFileEmbed(url) : undefined;
        const picture = !ref?.range && reviewImage(file, snapshot, label);
        if (picture) return `<figure>${picture}</figure>`;
        const text = diffFileText(asset, file);
        if (text === null || ref?.kind === "html" || /\.html?$/i.test(file)) return "";
        if (ref?.range) return `<pre>${esc(selectTextfileRange(text, ref.range))}</pre>`;
        const ext = fileExtension(file);
        if (ext === "csv" || ext === "tsv") {
            const table = parseContentSource(ext, text, file)?.blocks[0];
            if (table?.type === "table") {
                const counterpart = other?.files.get(file);
                const prior = counterpart && diffFileText(counterpart, file);
                const paired = prior ? parseContentSource(ext, prior, file)?.blocks[0] : undefined;
                // Only compare coordinates when both tables have the same dimensions.
                const cells =
                    paired?.type === "table" &&
                    paired.headers.length === table.headers.length &&
                    paired.rows.length === table.rows.length
                        ? [paired.headers, ...paired.rows].flat()
                        : undefined;
                let index = 0;
                const inlineText = (value: string) =>
                    !cells || cells[index++] === value
                        ? esc(value)
                        : `<span class="edit">${esc(value) || "&#8203;"}</span>`;
                return blocksHtml([{ ...table, tableMode: ref?.tableMode, alt: label }], {
                    ...emptyCtx,
                    inlineText,
                });
            }
        }
        return `<pre>${esc(text)}</pre>`;
    } catch {
        // An unavailable range or unsupported reference keeps its authored label.
        return "";
    }
};
