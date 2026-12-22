import type { Image, Link, List as MdList, PhrasingContent, Root, RootContent } from "mdast";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import type { Block, ListItem } from "./blocks.js";
import { compute, EngineError, engineEnabled } from "./compute.js";
import { parseFigureLink } from "./file-embed.js";
import { type MarkdownPlan, restoreFields, restorePlan, type WirePlan } from "./markdown-plan.js";
import { parseDocLink } from "./routing.js";
import { parseTermReference, termFileUrl } from "./term-reference.js";

const processor = unified().use(remarkParse).use(remarkFrontmatter).use(remarkGfm);
const createInlinePrinter = () => unified().use(remarkGfm).use(remarkStringify);
let inlinePrinter: ReturnType<typeof createInlinePrinter> | undefined;

// Read-only compiler pages can carry a plan. Editors always get a complete mutable tree.
export type MarkdownPage = Root | MarkdownPlan;
type MarkdownNode = Root | RootContent;

interface ParsedTree {
    id: string;
    root?: Root;
    analysis?: WirePlan;
}

// Some GFM literals are introduced by a later host transform without
// source spans. Check each token once, even in a long chain of URLs.
function ambiguousLiteral(text: string) {
    if (!/www\.|https?:\/\/|@/i.test(text)) return false;
    if (text.includes("\\[")) return true;
    // An open JSON array in an unrelated code block must not disable
    // Markdown parsing for a page containing links elsewhere.
    for (const [label] of text.matchAll(/\[[^[\]\r\n]*$/gm))
        if (/www\.|https?:\/\/|@/i.test(label)) return true;
    if (/(?:[^\s/([*_]|(?:^|[^/])\/)www\./i.test(text)) return true;
    if (text.includes("\\") || text.includes("@")) {
        for (const [word] of text.matchAll(/[^\s<>]+/g)) {
            if (word.includes("@") && /www\./i.test(word)) return true;
            if (word.includes("\\") && /www\.|https?:\/\//i.test(word)) return true;
        }
    }
    return false;
}

const adjacentSymbol = /[\u{10000}-\u{10ffff}][~*_]|[~*_][\u{10000}-\u{10ffff}]/u;

// An isolated, balanced span has unambiguous outer boundaries. A symbol
// inside a word can change delimiter flanking in the UTF-16 tokenizer.
function ambiguousDelimiter(text: string) {
    if (!adjacentSymbol.test(text)) return false;
    const plain = text.replace(
        /(^|[\s[(])(\*{1,2}|_{1,2}|~{1,2})([^*_~\\\x60<>[\]\r\n]+)\2(?=$|[\s\])])/gu,
        (match, prefix: string, _marker, content: string) =>
            content.trim() === content ? `${prefix} ` : match,
    );
    return adjacentSymbol.test(plain);
}

// The two tokenizers disagree on these constructs outside the dooc dialect.
// Decide before dispatch so all consumers of a source see the same tree.
export function rustMarkdownSupported(text: string): boolean {
    if (/[\uD800-\uDFFF]/u.test(text)) return false;
    if (ambiguousDelimiter(text)) return false;
    if (text.includes("[")) {
        if (/\[[ xX\t]\][ \t]*[\r\n]/.test(text)) return false;
        if (/\[[^[\]\r\n]*[\r\n]/.test(text) && (text.includes("][") || text.includes("]:")))
            return false;
        if (/!\[[^[\]\r\n]*!\[/.test(text)) return false;
        if (text.includes("]:") && /\[[^[\]\r\n]*[\\&]/.test(text)) return false;
    }
    if (ambiguousLiteral(text)) return false;
    if (text.includes("<")) {
        if (/^[\t >]*(?:[-+*]|\d{1,9}[.)])[\t ]+</m.test(text)) return false;
        if (text.includes("\\") && text.includes("@")) return false;
    }
    if (
        text.includes("\t") &&
        (/^[\t >]*(?:>|[-+*]|\d{1,9}[.)])[ \t]*\t/m.test(text) ||
            (text.includes("\t\t") && /^[\t >]*(?:>|[-+*]|\d{1,9}[.)])[\t ]/m.test(text)))
    )
        return false;
    if (text.includes("     ") && /^[ >]*(?:[-+*]|\d{1,9}[.)]) {5}/m.test(text)) return false;
    return true;
}

function parseEngine(sources: string[], analyze: boolean, callout?: boolean) {
    const pages: MarkdownPage[] = [];
    const result = compute<ParsedTree[]>(
        "markdown",
        sources.map((text, i) => ({ id: String(i), text, analyze, callout })),
        undefined,
        (items) => {
            for (const [i, item] of items.entries()) {
                if (analyze && item?.analysis && !item.root) {
                    pages.push(restorePlan(item.analysis, sources[i] as string, callout));
                } else if (
                    (!analyze || callout) &&
                    !item?.analysis &&
                    item?.root?.type === "root" &&
                    Array.isArray(item.root.children)
                ) {
                    restoreFields(item.root);
                    pages.push(item.root);
                } else throw new EngineError("response", "Invalid Markdown tree");
            }
        },
    );
    if (result) return pages;
}

function parseTree(raw: string, analyze: false): Root;
function parseTree(raw: string, analyze: true, callout?: boolean): MarkdownPage;
function parseTree(raw: string, analyze: boolean, callout?: boolean): MarkdownPage {
    if (engineEnabled("markdown") && rustMarkdownSupported(raw)) {
        const page = parseEngine([raw], analyze, callout)?.[0];
        if (page) return page;
    }
    return processor.parse(raw);
}

export const parseMdast = (raw: string): Root => parseTree(raw, false);
export const analyzeMdast = (raw: string): MarkdownPage => parseTree(raw, true);
export const analyzeCallout = (raw: string): MarkdownPage => parseTree(raw, true, true);
export const analyzeCallouts = (sources: string[]) => parseEngine(sources, true, true);

const recentTrees: { raw: string; tree: Root }[] = [];

/**
 * The tree of recently parsed text, for callers that only read it. One edit asks several
 * questions about the same text; each would otherwise parse all of it again.
 */
export const readMdast = (raw: string): Root => {
    const known = recentTrees.find((entry) => entry.raw === raw);
    if (known) return known.tree;
    const tree = parseMdast(raw);
    recentTrees.unshift({ raw, tree });
    recentTrees.length = Math.min(recentTrees.length, 4);
    return tree;
};

/** File previews occupy whole paragraphs; prose, lists and tables keep their inline layout. */
export const standaloneImages = (node: RootContent): Image[] =>
    node.type === "paragraph" &&
    node.children.every(
        (child) => child.type === "image" || (child.type === "text" && !child.value.trim()),
    )
        ? node.children.filter((child): child is Image => child.type === "image")
        : [];

export const embeddedImages = (root: MarkdownPage): Image[] => {
    if (root.type === "plan") return root.embeds.map((index) => root.nodes[index] as Image);
    const images: Image[] = [];
    visit(root, "paragraph", (node, _index, parent) => {
        if (parent?.type === "root" || parent?.type === "blockquote")
            images.push(...standaloneImages(node));
    });
    return images;
};

export const offsetAt = (body: string, line: number, column: number): number =>
    body
        .split("\n")
        .slice(0, line - 1)
        .reduce((offset, text) => offset + text.length + 1, 0) +
    column -
    1;

/** A closed fenced block. Offsets are UTF-16 offsets in the editor body. */
export function codeBlockAt(body: string, position: number) {
    if (!Number.isInteger(position) || position < 0 || position > body.length) {
        throw new Error("Invalid cursor position");
    }
    const tree = readMdast(body);
    let block:
        | {
              start: number;
              end: number;
              topLevel: boolean;
              meta: string;
              from: number;
              to: number;
              language: string;
              code: string;
              indent: string;
              eol: string;
              marker: string;
              offsets: number[];
          }
        | undefined;
    visit(tree, (node, _index, parent) => {
        if (node.type !== "code") return;
        const start = node.position
            ? offsetAt(body, node.position.start.line, node.position.start.column)
            : undefined;
        const end = node.position
            ? offsetAt(body, node.position.end.line, node.position.end.column)
            : undefined;
        if (start == null || end == null || position < start || position > end) return;
        const raw = body.slice(start, end);
        const opening = /^( {0,3})(`{3,}|~{3,})[^\r\n]*\r?\n/.exec(raw);
        if (!opening?.[2]) throw new Error("Select a fenced code block");
        const closing = /(?:^|\n)([ \t>]*)(`{3,}|~{3,})[ \t]*$/.exec(raw);
        if (
            !closing?.[2] ||
            closing[2][0] !== opening[2][0] ||
            closing[2].length < opening[2].length
        )
            throw new Error("Close the code fence before running a tool");
        const from = start + opening[0].length;
        const to = start + closing.index + (raw[closing.index] === "\n" ? 1 : 0);
        if (to < from) throw new Error("Invalid code fence");
        const offsets: number[] = [];
        let offset = from;
        const lines = body.slice(from, to).split(/\r?\n/);
        lines.pop();
        const values = node.value.replaceAll("\r\n", "\n").split("\n");
        for (const [index, line] of lines.entries()) {
            const value = values[index] ?? "";
            if (!line.endsWith(value)) throw new Error("Unsupported code indentation");
            offsets.push(offset + line.length - value.length);
            offset += line.length + (body[offset + line.length] === "\r" ? 2 : 1);
        }
        const code = node.value.replaceAll("\r\n", "\n");
        if (!offsets.length) offsets.push(from);
        block = {
            start,
            end,
            topLevel: parent?.type === "root",
            meta: node.meta ?? "",
            from,
            to,
            language: node.lang ?? "",
            code,
            indent: closing[1] ?? "",
            eol: opening[0].endsWith("\r\n") ? "\r\n" : "\n",
            marker: opening[2],
            offsets,
        };
    });
    if (!block) throw new Error("Place the cursor inside a fenced code block");
    return block;
}

/** Keep inline content as standard Markdown, including escapes and nested emphasis. */
export const inlineToText = (nodes: PhrasingContent[]): string => {
    const root: Root = {
        type: "root",
        children: [{ type: "paragraph", children: structuredClone(nodes) }],
    };
    visit(root, "link", (node) => {
        try {
            const file = parseTermReference(node.url);
            if (file) node.url = termFileUrl(file);
            const ref = parseDocLink(node.url) ?? parseFigureLink(node.url);
            if (ref)
                node.url =
                    termFileUrl(ref.file) +
                    (ref.fragment ? `#${encodeURIComponent(ref.fragment)}` : "");
        } catch {
            /* Reported by validation. */
        }
    });
    inlinePrinter ??= createInlinePrinter();
    return inlinePrinter.stringify(root).replace(/\n$/, "");
};

export const listItems = (n: MdList, convert?: (nodes: RootContent[]) => Block[]): ListItem[] =>
    n.children.map((li) => {
        if (convert && li.children.some((child) => child.type === "blockquote"))
            return { blocks: convert(li.children) };
        const text = li.children
            .filter((c) => c.type === "paragraph")
            .map((c) => inlineToText(c.children))
            .join("");
        const nested = li.children.filter((c) => c.type === "list") as MdList[];
        if (nested.length === 0) {
            return text;
        }
        return {
            text,
            children: nested.flatMap((c) => listItems(c, convert)),
            ...(nested[0]?.ordered ? { ordered: true } : {}),
        };
    });

/** Links inside callouts are authored Markdown; other code fences remain opaque. */
export const contentLinks = (
    root: MarkdownPage,
    readCallout: (text: string) => MarkdownPage = parseMdast,
): Link[] => {
    const links: Link[] = [];
    const collect = (node: MarkdownNode) => {
        if (node.type === "link") links.push(node);
        if (node.type === "code" && node.lang === "callouth") {
            const offset = node.position?.start.line ?? 0;
            for (const link of contentLinks(readCallout(node.value), readCallout)) {
                if (!link.position) {
                    links.push(link);
                    continue;
                }
                const { start, end } = link.position;
                links.push({
                    ...link,
                    position: {
                        ...link.position,
                        start: { ...start, line: start.line + offset },
                        end: { ...end, line: end.line + offset },
                    },
                });
            }
        }
    };
    if (root.type === "plan") {
        for (const index of root.links) collect(root.nodes[index] as MarkdownNode);
    } else visit(root, collect);
    return links;
};
