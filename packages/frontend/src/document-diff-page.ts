import type { RootContent } from "mdast";
import { type DocumentDiff, diffFileText } from "../../engine/src/compiler/document-diff.js";
import { toBlocks } from "../../engine/src/compiler/from-mdast.js";
import { parseFileEmbed } from "../../engine/src/core/file-embed.js";
import { blocksHtml, emptyCtx, escapeHtml as esc } from "../../engine/src/core/html.js";
import { parseMdast, standaloneImages } from "../../engine/src/core/markdown.js";
import { parseDocLink } from "../../engine/src/core/routing.js";
import type { ReviewPage } from "../../workspace/src/document-diff-tree.js";
import { type Changed, markdownExcerpt, touches } from "./document-diff-excerpt.js";
import { inlineChanges } from "./document-diff-inline.js";
import {
    hasSourceSwitch,
    type ReviewSide,
    readerEmbed,
    reviewImage,
    type Translate,
} from "./document-diff-reader.js";

export const pageChanges = (
    page: ReviewPage,
    other: ReviewPage | undefined,
    change: DocumentDiff["changes"][number] | undefined,
    before: boolean,
) => {
    if (
        other &&
        page.hash === other.hash &&
        (page.file ||
            (page.title === other.title &&
                page.field === other.field &&
                page.reference === other.reference))
    )
        return { changed: () => false, edits: [], before };
    if (
        !change ||
        !other ||
        change.fromPath !== (before ? page.file : other.file) ||
        change.toPath !== (before ? other.file : page.file)
    )
        return { changed: () => true, edits: undefined, before };
    const result = new Set<number>();
    const sign = before ? "-" : "+";
    for (const hunk of change.hunks) {
        let line = before ? hunk.oldStart : hunk.newStart;
        for (const entry of hunk.lines) {
            if (entry.startsWith(sign)) result.add(line++);
            else if (entry.startsWith(" ")) line++;
        }
    }
    return { changed: (line: number) => result.has(line), edits: change.edits, before };
};

const lineAttrs = (line: number | undefined, hidden = false) =>
    `${line ? ` data-line="${line}"` : ""}${hidden ? " data-context" : ""}`;

const markedSource = (
    lines: string[],
    changed: Changed,
    marks: ReturnType<typeof inlineChanges>,
    include?: Changed,
    offset?: number,
) => {
    const out: string[] = [];
    for (let i = 1; i <= lines.length + 1; i++) {
        const line = (offset ?? 0) + i;
        if (offset === undefined)
            for (const old of marks.removed.get(line) ?? [])
                out.push(
                    `<span${lineAttrs(old.line)}><del class="edit">${esc(old.text) || "&#8203;"}</del></span>`,
                );
        if (i > lines.length) continue;
        // The empty item from a final newline is not another source line.
        if (offset === undefined && i === lines.length && !lines[i - 1]) continue;
        const text = marks.source(lines[i - 1] ?? "", line);
        const tag = changed(line) ? "mark" : "span";
        out.push(
            `<${tag}${lineAttrs(line, include && !include(line))}>${text || "&#8203;"}</${tag}>`,
        );
    }
    return out.join("");
};

export const pageContent = (
    page: ReviewPage,
    { snapshot, pages: targets, files, embeds, placements }: ReviewSide,
    id: string,
    t: Translate,
    { changed, edits, before }: ReturnType<typeof pageChanges>,
    only: boolean,
    embed?: (file: string, url: string, label: string, key: string, html: string) => string,
): string => {
    const file = page.file && snapshot.files.get(page.file);
    const source = file && page.file ? diffFileText(file, page.file) : undefined;
    const declaration = `title: ${page.title}\n${page.field}: ${page.reference}`;
    const raw =
        source === null && file
            ? `${page.file} · ${file.data.length} bytes\nSHA-256 ${file.hash}`
            : (source ?? declaration);
    const sourceLines = raw.split("\n");
    const gutter =
        sourceLines.length > 99 ? ` style="--digits:${String(sourceLines.length).length}"` : "";
    const marks = inlineChanges(sourceLines, edits, before, only);
    let preview: string;
    let context: ReadonlySet<number> | undefined;
    const markBlock = (html: string) => `<div class="changed-block">${html}</div>`;
    if (!file || !page.file) {
        const children = (only ? [] : page.children).flatMap((child) => {
            const target = targets.get(child);
            return target ? [`<li><a href="#${target}">${esc(child.title)}</a></li>`] : [];
        });
        const ref = page.reference ? `<p><code>${esc(page.reference)}</code></p>` : "";
        preview =
            (only && !changed(1) ? "" : ref) +
            (children.length ? `<ul>${children.join("")}</ul>` : "");
        if (!preview) preview = `<p class="empty">${t("No page content.")}</p>`;
    } else {
        const image = reviewImage(page.file, snapshot, page.title);
        if (image) preview = changed(1) ? markBlock(image) : image;
        else if (source == null) {
            preview = `<p>${file.data.length} bytes · <code>${file.hash.slice(0, 12)}</code></p>`;
            if (changed(1)) preview = markBlock(preview);
        } else if (/\.(md|markdown)$/i.test(page.file)) {
            const tree = parseMdast(source);
            const excerpt = only ? markdownExcerpt(tree, changed, sourceLines) : undefined;
            context = excerpt?.sourceLines;
            const attrs = (node: RootContent, numbered = true) =>
                lineAttrs(
                    numbered ? node.position?.start.line : undefined,
                    excerpt && !excerpt.nodes.has(node),
                );
            const numbered = (node: RootContent, html: string) =>
                html.replace(/^<([\w-]+)/, `<$1${attrs(node)}`);
            const { blocks, lines } = toBlocks(tree, source);
            const linkHref = (url: string) => {
                if (url.startsWith("#")) return `#${id}-${url.slice(1)}`;
                try {
                    const ref = parseDocLink(url);
                    const target = ref && files.get(ref.file);
                    if (target && ref)
                        return `#${target}${ref.fragment ? `-${encodeURIComponent(ref.fragment)}` : ""}`;
                } catch {
                    /* Invalid authored links remain readable as text. */
                }
                return undefined;
            };
            const renderNode = (
                node: RootContent,
                input = toBlocks({ ...tree, children: [node] }, source).blocks,
            ): string => {
                const altered = touches(node, changed);
                if (node.type === "list") {
                    const tag = node.ordered ? "ol" : "ul";
                    const items = node.children.map((item, i) => {
                        const value = node.ordered ? ` value="${(node.start ?? 1) + i}"` : "";
                        return `<li${value}${attrs(item, false)}>${item.children.map((child) => renderNode(child)).join("")}</li>`;
                    });
                    return `<${tag}${attrs(node, false)}>${items.join("")}</${tag}>`;
                }
                if (node.type === "blockquote")
                    return `<blockquote${attrs(node, false)}>${node.children.map((child) => renderNode(child)).join("")}</blockquote>`;
                const html = blocksHtml(input, {
                    ...emptyCtx,
                    linkHref,
                    inlineText: altered ? marks.inline(node) : undefined,
                });
                if (node.type === "table") {
                    let row = 0;
                    return html
                        .replace(/^<table/, `<table${attrs(node, false)}`)
                        .replace(/<tr>/g, () => {
                            const current = node.children[row++];
                            if (!current) return "<tr>";
                            const marker = touches(current, changed) ? " data-changed" : "";
                            return `<tr${attrs(current)}${marker}>`;
                        });
                }
                if (node.type === "code" && input[0]?.type === "code" && node.position) {
                    const start = node.position.start.line;
                    const offset = /^\s*(?:`{3,}|~{3,})/.test(sourceLines[start - 1] ?? "")
                        ? start
                        : start - 1;
                    return html
                        .replace(/^<div/, `<div${attrs(node, false)}`)
                        .replace(
                            /<pre><code>[\s\S]*?<\/code><\/pre>/,
                            () =>
                                `<pre class="source-lines"><code>${markedSource(node.value.split("\n"), changed, marks, only ? changed : undefined, offset)}</code></pre>`,
                        );
                }
                const content = numbered(node, html);
                return altered && content ? markBlock(content) : content;
            };
            let at = 0;
            let covered = 0;
            const deletions = [...marks.removed];
            let nextDeletion = 0;
            const deletionsThrough = (end: number) => {
                let html = "";
                let next = deletions[nextDeletion];
                while (next && next[0] <= end) {
                    const deleted = next[1];
                    const text = deleted.map((row) => row.text).join("\n");
                    next = deletions[++nextDeletion];
                    html += `<div class="removed-block"${lineAttrs(deleted[0]?.line)}><del class="edit">${esc(text) || "&#8203;"}</del></div>`;
                }
                return html;
            };
            preview =
                tree.children
                    .map((node) => {
                        const start = node.position?.start.line ?? 1;
                        const end = node.position?.end.line ?? start;
                        const from = at;
                        while (at < blocks.length && (lines[at] ?? Infinity) <= end) at++;
                        // An HTML block already renders the Markdown between its tags.
                        if (from === at && start <= covered) return deletionsThrough(end);
                        if (blocks[at - 1]?.type === "container")
                            covered = (lines[at] ?? Infinity) - 1;
                        const slice = blocks
                            .slice(from, at)
                            .map((block) =>
                                block.type === "h"
                                    ? { ...block, slug: `${id}-${block.slug}` }
                                    : block,
                            );
                        const images = standaloneImages(node);
                        let html = "";
                        if (images.length)
                            html = images
                                .map((image) => {
                                    try {
                                        const pos = image.position?.start;
                                        const use = embeds.get(
                                            `${page.file}:${pos?.line}:${pos?.column}`,
                                        );
                                        const url = use?.url ?? image.url;
                                        const file = parseFileEmbed(url).file.replace(
                                            /^(\.\/)+/,
                                            "",
                                        );
                                        const label = image.alt || file;
                                        const key = `${id}-embed-${pos?.line}-${pos?.column}`;
                                        const rendered = readerEmbed(snapshot, file, url, label);
                                        const html =
                                            embed?.(file, url, label, key, rendered) ?? rendered;
                                        if (html) {
                                            if (use) placements.set(use, key);
                                            return `<div id="${key}" class="placement"${lineAttrs(pos?.line, excerpt && !excerpt.nodes.has(node))}>${html}</div>`;
                                        }
                                    } catch {
                                        /* Incomplete embeds retain their authored reference. */
                                    }
                                    return `<p${attrs(node)}>${esc(image.alt || image.url)} <code>${esc(image.url)}</code></p>`;
                                })
                                .join("");
                        else if (slice.length) html = renderNode(node, slice);
                        if (!html) {
                            const literal = source.slice(
                                node.position?.start.offset,
                                node.position?.end.offset,
                            );
                            html = `<pre${attrs(node)}>${esc(literal)}</pre>`;
                            if (touches(node, changed)) html = markBlock(html);
                        }
                        if (images.length && touches(node, changed)) html = markBlock(html);
                        return deletionsThrough(end) + html;
                    })
                    .join("") + deletionsThrough(Infinity);
        } else {
            const text = markedSource(sourceLines, changed, marks, only ? changed : undefined);
            return text
                ? `<pre class="source-lines source-only"${gutter}>${text}</pre>`
                : `<p class="empty">${t("No text changes")}</p>`;
        }
    }
    const rendered = `<article class="preview">${preview}</article>`;
    if (!hasSourceSwitch(page) || source === null) return rendered;
    const native = markedSource(
        sourceLines,
        changed,
        marks,
        only ? (line) => changed(line) || !!context?.has(line) : undefined,
    );
    return `<div class="views"${gutter}><div class="reader-view">${rendered}</div><div class="editor-view"><pre class="native source-lines">${native}</pre></div></div>`;
};
