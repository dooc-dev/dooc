// Converter from dialect mdast → normalized Block AST (internal module for build / preview only,
// outside the publish surface). The consumer contract (Block / TocEntry / slugify) lives in
// blocks.ts; validation is handled by dialect.ts.

import type { Heading, Table as MdTable, RootContent } from "mdast";
import { type Block, slugify, type TocEntry } from "../core/blocks.js";
import { compute, EngineError, engineEnabled } from "../core/compute.js";
import { parseFileEmbed } from "../core/file-embed.js";
import { visibleText } from "../core/inline.js";
import { inlineToText, listItems, type MarkdownPage, standaloneImages } from "../core/markdown.js";
import type { PreviewSettings } from "../core/previewers.js";
import { textfileName } from "../core/textfile.js";
import { parseContentCode } from "./code-blocks.js";
import { plannedBlocks } from "./markdown-plan.js";

const tableBlock = (t: MdTable): Block => {
    const [head, ...rows] = t.children;
    return {
        type: "table",
        headers: (head?.children ?? []).map((c) => inlineToText(c.children)),
        rows: rows.map((r) => r.children.map((c) => inlineToText(c.children))),
    };
};

/**
 * Dialect mdast → normalized Block[] + TOC. Heading slugs are made unique within the document.
 * `raw` is the whole source document, used to validate semantic code fences.
 * `lines` holds the source start line at the same index as blocks (1-indexed relative to the
 * whole raw, as root is).
 * Only the edit tool's "body element ↔ source line" mapping uses it (the rendering model
 * is unaffected).
 */
export const markdownBlocks = (
    root: MarkdownPage,
    raw: string,
    settings?: PreviewSettings,
    file?: string,
    figureName?: (file: string) => string,
    viewerSources = false,
): { blocks: Block[]; toc: TocEntry[]; lines: number[] } => {
    const lines: number[] = [];
    const headings: Extract<Block, { type: "h" }>[] = [];
    const heading = (level: Heading["depth"], text: string): Block => {
        const block = { type: "h" as const, level, text, slug: "" };
        headings.push(block);
        return block;
    };
    const convert = (nodes: RootContent[], topLevel = false): Block[] => {
        const blocks: Block[] = [];
        for (const n of nodes) {
            // Every push to blocks also pushes the source line in lockstep (defined in one place).
            const add = (b: Block): void => {
                blocks.push(b);
                if (topLevel) lines.push(n.position?.start.line ?? 1);
            };
            switch (n.type) {
                case "yaml":
                    break;
                case "heading":
                    add(heading(n.depth, inlineToText(n.children)));
                    break;
                case "blockquote":
                    add({ type: "quote", blocks: convert(n.children) });
                    break;
                case "paragraph": {
                    const images = standaloneImages(n);
                    if (!images.length) add({ type: "p", text: inlineToText(n.children) });
                    for (const image of images) {
                        try {
                            const { file, range, tableMode, kind, embed, recursive } =
                                parseFileEmbed(image.url, settings);
                            if (kind === "toc" || kind === "link-graph") {
                                const title = image.alt || undefined;
                                add(
                                    kind === "toc"
                                        ? {
                                              type: "pageContents",
                                              file,
                                              recursive: recursive ?? true,
                                              title,
                                          }
                                        : { type: "linkGraph", file, title },
                                );
                                if (topLevel)
                                    lines[lines.length - 1] = image.position?.start.line ?? 1;
                                continue;
                            }
                            if (kind === "external") {
                                add({
                                    type: "external",
                                    url: file,
                                    ...(image.alt ? { alt: image.alt } : {}),
                                });
                                if (topLevel)
                                    lines[lines.length - 1] = image.position?.start.line ?? 1;
                                continue;
                            }
                            if (figureName && kind !== "textfile") {
                                add({
                                    type: "figureRef",
                                    name: figureName(file),
                                    alt: image.alt ?? "",
                                });
                                if (topLevel)
                                    lines[lines.length - 1] = image.position?.start.line ?? 1;
                                continue;
                            }
                            add({
                                type: "code",
                                filename: file,
                                ...(range !== undefined ? { range } : {}),
                                ...(tableMode ? { tableMode } : {}),
                                ...(embed ? { embed } : {}),
                                ...(image.alt ? { alt: image.alt } : {}),
                                lang: (
                                    textfileName(file).match(/.+\.([^.]+)$/)?.[1] ??
                                    textfileName(file)
                                ).toLowerCase(),
                                lines: [],
                            });
                            if (topLevel) lines[lines.length - 1] = image.position?.start.line ?? 1;
                        } catch {
                            // parseDoc reports malformed URLs; do not try to read them.
                        }
                    }
                    break;
                }
                case "list":
                    add({
                        type: "list",
                        items: listItems(n, convert),
                        ...(n.ordered ? { ordered: true } : {}),
                    });
                    break;
                case "code": {
                    const parsed = parseContentCode(n, raw, file);
                    if (parsed) {
                        for (const block of parsed.blocks)
                            add(
                                viewerSources
                                    ? {
                                          ...block,
                                          inlineFile: { name: `inline.${n.lang}`, source: n.value },
                                      }
                                    : block,
                            );
                        break;
                    }
                    add({
                        type: "code",
                        lines: n.value.split("\n"),
                        ...(n.lang != null ? { lang: n.lang } : {}),
                        ...(viewerSources && n.lang?.startsWith(".")
                            ? { inlineFile: { name: `inline${n.lang}`, source: n.value } }
                            : {}),
                    });
                    break;
                }
                case "table":
                    add(tableBlock(n));
                    break;
                default:
                    break;
            }
        }
        return blocks;
    };
    const blocks =
        root.type === "plan"
            ? plannedBlocks(root, lines, heading, convert)
            : convert(root.children, true);
    const labels = visibleText({})(headings.map((h) => h.text));
    const toc = headings.map(({ level }, i) => ({
        depth: level,
        text: labels[i] as string,
        slug: "",
    }));
    const anchors =
        toc.length && engineEnabled("anchors")
            ? compute<string[]>("anchors", labels, undefined, (result) => {
                  if (
                      result.some(
                          (s) =>
                              typeof s !== "string" ||
                              !/^[a-z0-9_][a-z0-9_-]*$/.test(s) ||
                              s.endsWith("-"),
                      ) ||
                      new Set(result).size !== result.length
                  )
                      throw new EngineError("response", "Invalid heading anchors");
              })
            : undefined;
    const lastSuffix = new Map<string, number>();
    let unslugged = 0;
    toc.forEach((entry, index) => {
        let slug = anchors?.[index];
        if (!slug) {
            // A generated slug can itself be the base of a later heading.
            const base = slugify(entry.text) || `section-${++unslugged}`;
            slug = base;
            let suffix = lastSuffix.get(base) ?? 0;
            while (lastSuffix.has(slug)) slug = `${base}-${++suffix}`;
            lastSuffix.set(base, suffix);
            if (slug !== base) lastSuffix.set(slug, 0);
        }
        entry.slug = slug;
        const block = headings[index];
        if (block) block.slug = slug;
    });
    return { blocks, toc, lines };
};
