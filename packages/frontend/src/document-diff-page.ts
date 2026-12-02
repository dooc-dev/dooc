import type { RootContent } from "mdast";
import {
    type DiffSnapshot,
    type DocumentDiff,
    diffFileText,
} from "../../engine/src/compiler/document-diff.js";
import { toBlocks } from "../../engine/src/compiler/from-mdast.js";
import { selectTextfileRange } from "../../engine/src/compiler/textfile.js";
import { parseFileEmbed } from "../../engine/src/core/file-embed.js";
import { fileExtension } from "../../engine/src/core/files.js";
import { blocksHtml, emptyCtx, escapeHtml as esc } from "../../engine/src/core/html.js";
import { parseMdast, standaloneImages } from "../../engine/src/core/markdown.js";
import { parseDocLink } from "../../engine/src/core/routing.js";
import type { ReviewPage } from "../../workspace/src/document-diff-tree.js";
import { type Changed, markdownExcerpt, touches } from "./document-diff-excerpt.js";

export type Translate = (key: string) => string;

export const changedLines = (
    page: ReviewPage,
    other: ReviewPage | undefined,
    change: DocumentDiff["changes"][number] | undefined,
    before: boolean,
): Changed => {
    if (
        other &&
        page.hash === other.hash &&
        (page.file ||
            (page.title === other.title &&
                page.field === other.field &&
                page.reference === other.reference))
    )
        return () => false;
    if (
        !change ||
        !other ||
        change.fromPath !== (before ? page.file : other.file) ||
        change.toPath !== (before ? other.file : page.file)
    )
        return () => true;
    const result = new Set<number>();
    const sign = before ? "-" : "+";
    for (const hunk of change.hunks) {
        let line = before ? hunk.oldStart : hunk.newStart;
        for (const entry of hunk.lines) {
            if (entry.startsWith(sign)) result.add(line++);
            else if (entry.startsWith(" ")) line++;
        }
    }
    return (line) => result.has(line);
};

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

export const breadcrumb = (page: ReviewPage): string => {
    const titles = [];
    for (let current: ReviewPage | undefined = page; current; current = current.parent)
        titles.unshift(current.sidebarTitle ?? current.title);
    return titles.join(" / ");
};

export const removedLines = (change: DocumentDiff["changes"][number] | undefined) => {
    const removed = new Map<number, string[]>();
    for (const hunk of change?.hunks ?? []) {
        let line = hunk.newStart;
        for (let i = 0; i < hunk.lines.length; i++) {
            const entry = hunk.lines[i] ?? "";
            if (entry.startsWith("-")) {
                const lines = [entry.slice(1)];
                while (hunk.lines[i + 1]?.startsWith("-"))
                    lines.push((hunk.lines[++i] ?? "").slice(1));
                if (!hunk.lines[i + 1]?.startsWith("+")) removed.set(line, lines);
            } else if (/^[ +]/.test(entry)) line++;
        }
    }
    return removed;
};

const markedSource = (
    source: string,
    changed: Changed,
    include?: Changed,
    removed?: Map<number, string[]>,
) => {
    const lines = source.split("\n");
    const out: string[] = [];
    for (let i = 1; i <= lines.length + 1; i++) {
        for (const old of removed?.get(i) ?? []) out.push(`<del>${esc(old) || "&#8203;"}</del>`);
        if (i > lines.length || (include && !include(i))) continue;
        const text = esc(lines[i - 1] ?? "");
        out.push(
            changed(i) ? `<mark>${text || "&#8203;"}</mark>` : `<span>${text || "&#8203;"}</span>`,
        );
    }
    return out.join("");
};

export const pageContent = (
    page: ReviewPage,
    snapshot: DiffSnapshot,
    targets: ReadonlyMap<ReviewPage, string>,
    files: ReadonlyMap<string, string>,
    id: string,
    t: Translate,
    changed: Changed,
    only: boolean,
    removed?: Map<number, string[]>,
): string => {
    const file = page.file && snapshot.files.get(page.file);
    const source = file && page.file ? diffFileText(file, page.file) : undefined;
    const declaration = `title: ${page.title}\n${page.field}: ${page.reference}`;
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
        } else if (/\.md$/i.test(page.file)) {
            const tree = parseMdast(source);
            const sourceLines = source.split("\n");
            const excerpt = only ? markdownExcerpt(tree, changed, sourceLines) : undefined;
            context = excerpt?.sourceLines;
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
                if (altered && node.type === "list") {
                    const tag = node.ordered ? "ol" : "ul";
                    const items = node.children.map((item, i) => {
                        const index =
                            node.ordered &&
                            (excerpt?.listNumbers.get(item.position?.start.line ?? 0) ??
                                (node.start ?? 1) + i);
                        return `<li${typeof index === "number" ? ` value="${index}"` : ""}>${item.children.map((child) => renderNode(child)).join("")}</li>`;
                    });
                    return `<${tag}>${items.join("")}</${tag}>`;
                }
                if (altered && node.type === "blockquote")
                    return `<blockquote>${node.children.map((child) => renderNode(child)).join("")}</blockquote>`;
                const html = blocksHtml(input, { ...emptyCtx, linkHref });
                if (!altered) return html;
                if (node.type === "table") {
                    let row = 0;
                    return html.replace(/<tr>/g, () => {
                        const current = node.children[row++];
                        return current && touches(current, changed)
                            ? '<tr class="changed-row">'
                            : "<tr>";
                    });
                }
                if (node.type === "code" && input[0]?.type === "code" && node.position) {
                    const start = node.position.start.line;
                    const offset = /^\s*(?:`{3,}|~{3,})/.test(sourceLines[start - 1] ?? "")
                        ? start
                        : start - 1;
                    const lineChanged = (line: number) => changed(offset + line);
                    return html.replace(
                        /<pre><code>[\s\S]*?<\/code><\/pre>/,
                        () =>
                            `<pre class="source-lines"><code>${markedSource(node.value, lineChanged, only ? lineChanged : undefined)}</code></pre>`,
                    );
                }
                return html ? markBlock(html) : "";
            };
            let at = 0;
            const deletions = [...(removed ?? [])];
            let nextDeletion = 0;
            const deletionsThrough = (end: number) => {
                let html = "";
                let next = deletions[nextDeletion];
                while (next && next[0] <= end) {
                    const text = next[1].join("\n");
                    next = deletions[++nextDeletion];
                    html += `<div class="removed-block"><pre>${esc(text) || "&#8203;"}</pre></div>`;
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
                        if (excerpt && !excerpt.nodes.has(node)) return "";
                        const selected = excerpt?.nodes.get(node) ?? node;
                        const slice = (
                            selected === node
                                ? blocks.slice(from, at)
                                : toBlocks({ ...tree, children: [selected] }, source).blocks
                        ).map((block) =>
                            block.type === "h" ? { ...block, slug: `${id}-${block.slug}` } : block,
                        );
                        const images = standaloneImages(node);
                        let html = "";
                        if (images.length)
                            html = images
                                .map((image) => {
                                    try {
                                        const ref = parseFileEmbed(image.url);
                                        const asset = snapshot.files.get(ref.file);
                                        const picture =
                                            !ref.range &&
                                            reviewImage(ref.file, snapshot, image.alt ?? ref.file);
                                        if (picture) return `<figure>${picture}</figure>`;
                                        if (asset && ref.kind === "textfile") {
                                            const text = diffFileText(asset, ref.file);
                                            if (text !== null)
                                                return `<pre>${esc(selectTextfileRange(text, ref.range))}</pre>`;
                                        }
                                    } catch {
                                        /* Incomplete embeds retain their authored reference. */
                                    }
                                    return `<p>${esc(image.alt || image.url)} <code>${esc(image.url)}</code></p>`;
                                })
                                .join("");
                        else if (slice.length) html = renderNode(selected, slice);
                        if (!html) {
                            const literal = source.slice(
                                node.position?.start.offset,
                                node.position?.end.offset,
                            );
                            html = `<pre>${esc(literal)}</pre>`;
                            if (touches(node, changed)) html = markBlock(html);
                        }
                        if (images.length && touches(node, changed)) html = markBlock(html);
                        return deletionsThrough(end) + html;
                    })
                    .join("") + deletionsThrough(Infinity);
        } else
            preview = `<pre class="source-lines">${markedSource(source, changed, only ? changed : undefined, removed)}</pre>`;
    }
    const raw =
        source === null && file
            ? `${page.file} · ${file.data.length} bytes\nSHA-256 ${file.hash}`
            : (source ?? declaration);
    const native = markedSource(
        raw,
        changed,
        only ? (line) => changed(line) || !!context?.has(line) : undefined,
        removed,
    );
    return `<article class="preview">${preview}</article><pre class="native source-lines">${native}</pre>`;
};
