// Validate authored Markdown, front matter, semantic code fences, and file references.
import type { Image, Link, Node, Parent, Root, RootContent } from "mdast";
import { visit } from "unist-util-visit";
import type { TermEntry } from "../core/content-types.js";
import { parseFigureLink, parseFileEmbed } from "../core/file-embed.js";
import { formatReference } from "../core/format-collections.js";
import {
    analyzeMdast,
    contentLinks,
    embeddedImages,
    type MarkdownPage,
    parseMdast,
} from "../core/markdown.js";
import { isMarkupImage, markupErrors, markupImages, markupLinks } from "../core/markdown-html.js";
import { type ResourceScan, scanResources } from "../core/markdown-resources.js";
import type { PreviewSettings } from "../core/previewers.js";
import { isReferenceUrl, parseDocLink } from "../core/routing.js";
import { parseTermReference } from "../core/term-reference.js";
import { parseTextfileRange } from "../core/textfile.js";
import { prepareCallouts, readCallout } from "./callouts.js";
import { parseContentCode } from "./code-blocks.js";
import { withinRead } from "./ignored-files.js";
import { prepareRecords } from "./record-batch.js";

export { parseMdast } from "../core/markdown.js";

export interface ParsedDoc<T extends MarkdownPage = Root> {
    terms: TermEntry[];
    /** Source passed to parse; root position offsets use it. */
    source: string;
    root: T;
    errors: string[];
}

// Unsupported nodes are reported before conversion so source content is never silently dropped.
const ALLOWED_TYPES = new Set([
    "root",
    "yaml",
    "paragraph",
    "heading",
    "list",
    "listItem",
    "code",
    "inlineCode",
    "table",
    "tableRow",
    "tableCell",
    "text",
    "link",
    "image",
    "strong",
    "emphasis",
    "blockquote",
]);

// Checked as a group because tags pair up across siblings.
const checkMarkup = (root: Root, errors: string[]): void => {
    for (const error of markupErrors(root)) errors.push(`L${error.line}: ${error.message}`);
    for (const { url, position } of markupImages(root)) {
        const at = `L${position?.start.line ?? "?"}`;
        try {
            const { file, kind } = parseFileEmbed(url);
            const remote = kind === "external";
            if (remote && !/^https:/i.test(url)) throw new Error("remote images require HTTPS");
            if (!remote && (kind !== "figure" || !isMarkupImage(file)))
                throw new Error(`expected an image file: ${url}`);
        } catch (error) {
            errors.push(`${at}: ${error instanceof Error ? error.message : error}`);
        }
    }
};

const line = (n: Node): string => (n.position ? `L${n.position.start.line}` : "L?");

// Quotes retain their block structure even when nested inside list items.
const checkListItem = (n: Parent, errors: string[]): void => {
    for (const child of n.children) {
        if (child.type !== "paragraph" && child.type !== "list" && child.type !== "blockquote") {
            errors.push(
                `${line(child)}: ${child.type} is not allowed directly under listItem (paragraph / list / quote only)`,
            );
        }
    }
};

const checkLink = (n: Link, errors: string[]): void => {
    if (!isReferenceUrl(n.url))
        errors.push(`${line(n)}: links require a local reference, HTTP(S) URL or email address`);
    try {
        parseDocLink(n.url);
        parseFigureLink(n.url);
        parseTermReference(n.url);
    } catch (error) {
        errors.push(`${line(n)}: ${error instanceof Error ? error.message : error}`);
    }
    if (n.url.startsWith("doc:"))
        errors.push(`${line(n)}: use a Markdown file link instead of doc:`);
    if (n.url === "") {
        errors.push(`${line(n)}: link with an empty URL`);
    }
};

/** Full trees, compiler plans and compact scans can all supply resource events.
 * A consumer requesting a mutable tree always gets the complete mdast. */
const markdownEntry = (source: string) =>
    withinRead<{ tree?: MarkdownPage; scan?: ResourceScan }>(`markdown\0${source}`, () => ({}));

export const markdownTree = (input: string | ParsedDoc<MarkdownPage>): MarkdownPage => {
    const source = typeof input === "string" ? input : input.source;
    const entry = markdownEntry(source);
    entry.tree ??= typeof input === "string" ? analyzeMdast(source) : input.root;
    return entry.tree;
};

export const markdownResources = (source: string) => {
    const entry = markdownEntry(source);
    if (entry.tree) return entry.tree;
    entry.scan ??= scanResources(source);
    return entry.scan ?? markdownTree(source);
};

export const parseDoc = (raw: string, settings?: PreviewSettings, file?: string): ParsedDoc => {
    const entry = markdownEntry(raw);
    if (entry.tree?.type !== "root") entry.tree = parseMdast(raw);
    const root = entry.tree;
    return { source: raw, root, ...validateDoc(root, raw, settings, file) };
};

export const parsePage = (
    raw: string,
    settings?: PreviewSettings,
    file?: string,
): ParsedDoc<MarkdownPage> => {
    const root = markdownTree(raw);
    return { source: raw, root, ...validateDoc(root, raw, settings, file) };
};

function validateDoc(root: MarkdownPage, raw: string, settings?: PreviewSettings, file?: string) {
    const errors: string[] = [];
    const embeds = root.type === "plan" ? undefined : new Set(embeddedImages(root));
    const terms: TermEntry[] = [];

    const checkNode = (node: Root | RootContent, top: boolean) => {
        switch (node.type) {
            case "code": {
                const parsed = parseContentCode(node, raw, file);
                if (!parsed) break;
                if (!top) {
                    errors.push(`${line(node)}: ${node.lang} must be a top-level code block`);
                    break;
                }
                for (const error of parsed.errors)
                    errors.push(
                        `L${(node.position?.start.line ?? 0) + 1 + error.line}: ${node.lang} ${error.message}`,
                    );
                for (const block of parsed.blocks)
                    if (block.type === "term") terms.push(block.entry);
                break;
            }
            case "image": {
                if (embeds && !embeds.has(node as Image)) {
                    errors.push(`${line(node)}: file previews must occupy a standalone paragraph`);
                    break;
                }
                try {
                    const { range } = parseFileEmbed((node as Image).url, settings);
                    if (range !== undefined) parseTextfileRange(range);
                } catch (error) {
                    errors.push(`${line(node)}: ${error instanceof Error ? error.message : error}`);
                }
                break;
            }
            case "listItem":
                checkListItem(node as Parent, errors);
                break;
            case "link":
                checkLink(node as Link, errors);
                break;
            default:
                break;
        }
    };
    if (root.type === "plan") {
        const callouts: string[] = [];
        const records: string[] = [];
        for (const event of root.scan.events) {
            if (event.type !== "code") continue;
            if (event.lang === "callouth") callouts.push(event.value);
            if (event.lang === "termth") records.push(event.value);
        }
        prepareCallouts(callouts);
        prepareRecords(records);
        for (const check of root.checks) {
            if (typeof check === "string") errors.push(check);
            else checkNode(root.nodes[check.index] as RootContent, check.top);
        }
    } else {
        // Titles live in the manifest; a leading YAML block would otherwise render as stray text.
        if (root.children[0]?.type === "yaml")
            errors.push("front-matter (---) is not supported; set the title in dooc.yaml");

        visit(root, (node, _index, parent) => {
            if (
                node.type === "text" &&
                /(?:^|\n)[ \t]*:{2,}[a-z]+\b/.test(
                    raw.slice(node.position?.start.offset, node.position?.end.offset),
                )
            )
                errors.push(
                    `${line(node)}: removed directive; use Markdown file links or callouth / schemath / graphth / termth code fences`,
                );
            if (node.type === "html") {
                for (const link of markupLinks(node)) checkLink(link, errors);
                return;
            }
            if (!ALLOWED_TYPES.has(node.type)) {
                errors.push(`${line(node)}: ${node.type} is outside the dialect`);
                return;
            }
            checkNode(node, parent?.type === "root");
        });
        checkMarkup(root, errors);
    }

    return { errors, terms };
}

/**
 * Collect files referenced by Markdown links and embeds for validation and export.
 */
export const collectRefs = (root: MarkdownPage, settings?: PreviewSettings) =>
    collectUrlRefs(
        {
            embeds: [
                ...embeddedImages(root),
                ...(root.type === "root" ? markupImages(root) : []),
            ].map((image) => image.url),
            links: contentLinks(root, readCallout).map((link) => link.url),
        },
        settings,
    );

export const collectUrlRefs = (
    urls: { embeds: string[]; links: string[] },
    settings?: PreviewSettings,
): { figures: string[]; terms: string[]; textfiles: string[] } => {
    const figures: string[] = [];
    const terms: string[] = [];
    const textfiles: string[] = [];
    for (const url of urls.embeds) {
        try {
            const { file, kind } = parseFileEmbed(url, settings);
            if (kind === "toc" || kind === "link-graph" || formatReference(file) !== undefined)
                continue;
            if (kind === "textfile") textfiles.push(file);
            else if (kind !== "external") figures.push(file);
        } catch {
            // Invalid references are reported by parseDoc and must not reach file I/O.
        }
    }
    for (const url of urls.links) {
        try {
            const file = parseTermReference(url);
            if (file) terms.push(file);
            const figure = parseFigureLink(url);
            if (figure) figures.push(figure.file);
        } catch {
            /* Validation reports invalid file paths. */
        }
    }
    return {
        figures: [...new Set(figures)],
        terms: [...new Set(terms)],
        textfiles: [...new Set(textfiles)],
    };
};
