import type { Image, Link, List as MdList, PhrasingContent, Root, RootContent } from "mdast";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import type { BlockPlan } from "../compiler/markdown-plan.js";
import type { Block, ListItem } from "./blocks.js";
import { compute, EngineError, engineEnabled } from "./compute.js";
import { parseFigureLink } from "./file-embed.js";
import { parseDocLink } from "./routing.js";
import { parseTermReference, termFileUrl } from "./term-reference.js";

const processor = unified().use(remarkParse).use(remarkFrontmatter).use(remarkGfm);
const createInlinePrinter = () => unified().use(remarkGfm).use(remarkStringify);
let inlinePrinter: ReturnType<typeof createInlinePrinter> | undefined;

type MarkdownNode = Root | RootContent;

interface Analysis {
    count: number;
    blocks: BlockPlan[];
    checks: (string | { index: number; top: boolean })[];
    embeds: number[];
    links: number[];
    prose: (number | { text: string; line: number; column: number })[];
}

// Only compiler-owned read-only trees carry this plan. Mutable trees used by
// editors and formatters never expose stale references after a change.
const plans = new WeakMap<Root, Analysis & { nodes: MarkdownNode[] }>();
export const markdownAnalysis = (root: Root) => plans.get(root);

// The Rust mdast serializer omits absent fields that remark exposes as null.
function restoreFields(node: MarkdownNode, nodes?: MarkdownNode[]) {
    nodes?.push(node);
    switch (node.type) {
        case "code":
            node.lang ??= null;
            node.meta ??= null;
            break;
        case "list":
            node.start ??= null;
            break;
        case "listItem":
            node.checked ??= null;
            break;
        case "link":
        case "image":
        case "definition":
            node.title ??= null;
            break;
    }
    if ("children" in node) for (const child of node.children) restoreFields(child, nodes);
}

interface ParsedTree {
    id: string;
    root: Root;
    analysis?: Analysis;
}

// The two tokenizers disagree on these constructs outside the dooc dialect.
// Decide before dispatch so all consumers of a source see the same tree.
export function rustMarkdownSupported(text: string): boolean {
    if (/[\uD800-\uDFFF]/u.test(text)) return false;
    if (text.includes("[")) {
        if (/\[[^[\]\r\n]*[\r\n]/.test(text) && (text.includes("][") || text.includes("]:")))
            return false;
        if (/!\[[^[\]\r\n]*!\[/.test(text)) return false;
        if (text.includes("]:") && /\[[^[\]\r\n]*[\\&]/.test(text)) return false;
    }
    if (text.includes("<")) {
        if (/^[\t >]*(?:[-+*]|\d{1,9}[.)])[\t ]+</m.test(text)) return false;
        if (text.includes("\\") && text.includes("@")) return false;
    }
    if (text.includes("\t\t") && /^[\t >]*(?:>|[-+*]|\d{1,9}[.)])[\t ]/m.test(text)) return false;
    return true;
}

function parseTree(raw: string, analyze: boolean) {
    if (engineEnabled("markdown") && rustMarkdownSupported(raw)) {
        const result = compute<ParsedTree[]>(
            "markdown",
            [{ id: "0", text: raw, analyze }],
            undefined,
            ([item]) => {
                if (
                    item?.root?.type !== "root" ||
                    !Array.isArray(item.root.children) ||
                    !!item.analysis !== analyze
                )
                    throw new EngineError("response", "Invalid Markdown tree");
                const { root, analysis } = item;
                const nodes: MarkdownNode[] | undefined = analysis ? [] : undefined;
                restoreFields(root, nodes);
                if (analysis && nodes) {
                    if (nodes.length !== analysis.count)
                        throw new EngineError("response", "Invalid Markdown plan");
                    plans.set(root, { ...analysis, nodes });
                }
            },
        );
        if (result?.[0]) return result[0].root;
    }
    return processor.parse(raw);
}

export const parseMdast = (raw: string): Root => parseTree(raw, false);
export const analyzeMdast = (raw: string): Root => parseTree(raw, true);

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

export const embeddedImages = (root: Root): Image[] => {
    const analysis = markdownAnalysis(root);
    if (analysis) return analysis.embeds.map((index) => analysis.nodes[index] as Image);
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
export const contentLinks = (root: Root): Link[] => {
    const links: Link[] = [];
    const collect = (node: MarkdownNode) => {
        if (node.type === "link") links.push(node);
        if (node.type === "code" && node.lang === "callouth") {
            for (const link of contentLinks(parseMdast(node.value))) {
                if (link.position) {
                    link.position.start.line += node.position?.start.line ?? 0;
                    link.position.end.line += node.position?.start.line ?? 0;
                }
                links.push(link);
            }
        }
    };
    const analysis = markdownAnalysis(root);
    if (analysis) {
        for (const index of analysis.links) collect(analysis.nodes[index] as MarkdownNode);
    } else visit(root, collect);
    return links;
};
