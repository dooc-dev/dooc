// Markdown inline content, with file-backed term labels resolved from source files.
import type { RootContent } from "mdast";
import { compute, engineEnabled } from "./compute.js";
import type { TermEntry } from "./content-types.js";
import { parseMdast, rustMarkdownSupported } from "./markdown.js";
import { parseTermReference } from "./term-reference.js";

export type InlineSegment =
    | { kind: "text"; text: string }
    | { kind: "code"; text: string }
    | { kind: "strong" | "emphasis"; text: string; children: InlineSegment[] }
    | { kind: "link"; text: string; url: string; children?: InlineSegment[] }
    | { kind: "term"; id: string; text: string; children?: InlineSegment[] };

export const termMap = (terms: readonly TermEntry[]): Map<string, TermEntry> =>
    new Map(terms.map((entry) => [entry.id, entry]));

export interface InlineContext {
    terms?: readonly TermEntry[];
}

export const inlineParser = (ctx: InlineContext = {}) => {
    const terms = termMap(ctx.terms ?? []);
    const resolveLink = (url: string, text: string, children?: InlineSegment[]): InlineSegment => {
        let id: string | undefined;
        try {
            id = parseTermReference(url);
        } catch {
            /* The compiler reports invalid paths. */
        }
        const formatted = children?.some((child) => child.kind !== "text") ? { children } : {};
        return id
            ? { kind: "term", id, text: text || terms.get(id)?.name || url, ...formatted }
            : { kind: "link", text, url, ...formatted };
    };
    const segments = (nodes: readonly RootContent[]): InlineSegment[] =>
        nodes.flatMap((node): InlineSegment[] => {
            if (node.type === "inlineCode") return [{ kind: "code", text: node.value }];
            if ("value" in node) return [{ kind: "text", text: node.value }];
            if (!("children" in node)) return [];
            const children = segments(node.children);
            const text = children.map((child) => child.text).join("");
            if (node.type === "strong" || node.type === "emphasis")
                return [{ kind: node.type, text, children }];
            if (node.type === "link") {
                return [resolveLink(node.url, text, children)];
            }
            return children;
        });
    const resolve = (part: InlineSegment): InlineSegment => {
        if (part.kind === "link") return resolveLink(part.url, part.text, part.children);
        if (part.kind === "strong" || part.kind === "emphasis") {
            const children = part.children.map(resolve);
            return { ...part, children, text: children.map((c) => c.text).join("") };
        }
        return part;
    };
    const segment = (text: string) => {
        if (engineEnabled("inline") && rustMarkdownSupported(text)) {
            const parts = compute<InlineSegment[]>("inline", text);
            if (parts) return parts.map(resolve);
        }
        return segments(parseMdast(text).children);
    };
    return { segment, resolve };
};

export const inlineSegmenter = (ctx: InlineContext = {}) => inlineParser(ctx).segment;
