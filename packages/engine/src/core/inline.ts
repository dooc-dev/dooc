// Markdown inline content, with file-backed term labels resolved from source files.
import type { RootContent } from "mdast";
import { compute, EngineError, hasCompiler } from "./compute.js";
import type { TermEntry } from "./content-types.js";
import { parseMdast, rustMarkdownSupported } from "./markdown.js";
import { type MarkupNode, markupTree } from "./markdown-html.js";
import { parseTermReference } from "./term-reference.js";

export type InlineSegment =
    | { kind: "text"; text: string }
    | { kind: "code"; text: string }
    | { kind: "strong" | "emphasis"; text: string; children: InlineSegment[] }
    | { kind: "markup"; tag: "sub" | "sup" | "kbd"; text: string; children: InlineSegment[] }
    | { kind: "break"; text: string }
    | {
          kind: "image";
          text: string;
          url: string;
          alt: string;
          width?: number;
          height?: number;
          /** Alternatives by color scheme, from the sources of a picture element. */
          themes?: Partial<Record<"light" | "dark", string>>;
      }
    | { kind: "link"; text: string; url: string; children?: InlineSegment[] }
    | { kind: "term"; id: string; text: string; children?: InlineSegment[] };

// Terms are resolved in the host only after the entire response passes validation.
export function validSegment(part: InlineSegment, depth = 0): boolean {
    if (depth > 100 || typeof part?.text !== "string") return false;
    switch (part.kind) {
        case "code":
        case "text":
            return true;
        case "link":
            if (typeof part.url !== "string") return false;
            if (part.children === undefined) return true;
            return (
                Array.isArray(part.children) &&
                part.children.every((c) => validSegment(c, depth + 1))
            );
        case "strong":
        case "emphasis":
            return (
                Array.isArray(part.children) &&
                part.children.every((c) => validSegment(c, depth + 1))
            );
        default:
            return false;
    }
}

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
    const element = (node: Extract<MarkupNode, { type: "element" }>): InlineSegment[] => {
        const { tag, attributes } = node;
        if (tag === "br") return [{ kind: "break", text: " " }];
        if (tag === "img" || tag === "picture") {
            const children = node.children.filter((child) => child.type === "element");
            const image = tag === "img" ? node : children.find((child) => child.tag === "img");
            if (!image) return [];
            const { src = "", alt = "", width, height } = image.attributes;
            const themes = Object.fromEntries(
                children
                    .filter((child) => child.tag === "source")
                    .map(({ attributes: { media = "", srcset } }) => [
                        media.includes("dark") ? "dark" : "light",
                        srcset,
                    ]),
            );
            return [
                {
                    kind: "image",
                    text: "",
                    url: src,
                    alt,
                    ...(width ? { width: Number(width) } : {}),
                    ...(height ? { height: Number(height) } : {}),
                    ...(Object.keys(themes).length ? { themes } : {}),
                },
            ];
        }
        const children = markup(node.children);
        const text = children.map((child) => child.text).join("");
        if (tag === "a") return [resolveLink(attributes.href ?? "", text, children)];
        if (tag === "b" || tag === "strong") return [{ kind: "strong", text, children }];
        if (tag === "i" || tag === "em") return [{ kind: "emphasis", text, children }];
        if (tag === "sub" || tag === "sup" || tag === "kbd")
            return [{ kind: "markup", tag, text, children }];
        return children;
    };
    const markup = (nodes: readonly MarkupNode[]): InlineSegment[] =>
        nodes.flatMap((node) => (node.type === "element" ? element(node) : segments([node])));
    const segments = (nodes: readonly RootContent[]): InlineSegment[] => {
        if (nodes.some((node) => node.type === "html")) {
            try {
                return markup(markupTree(nodes));
            } catch {
                /* Invalid drafts show their source; validation reports the error. */
            }
        }
        return nodes.flatMap((node): InlineSegment[] => {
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
    };
    const resolve = (part: InlineSegment): InlineSegment => {
        if (part.kind === "link") return resolveLink(part.url, part.text, part.children);
        if (part.kind === "strong" || part.kind === "emphasis") {
            const children = part.children.map(resolve);
            return { ...part, children, text: children.map((c) => c.text).join("") };
        }
        return part;
    };
    const segment = (text: string) => {
        if (hasCompiler() && rustMarkdownSupported(text)) {
            const parts = compute<InlineSegment[]>("inline", text, undefined, (result) => {
                if (!result.every((part) => validSegment(part)))
                    throw new EngineError("response", "Invalid inline segment");
            });
            return parts.map(resolve);
        }
        return segments(parseMdast(text).children);
    };
    return { segment, resolve };
};

export const inlineSegmenter = (ctx: InlineContext = {}) => inlineParser(ctx).segment;

/** Keep glossary resolution local to the current document snapshot. */
export function visibleText(ctx: InlineContext) {
    const segment = inlineSegmenter(ctx);
    const plain = (text: string) =>
        segment(text)
            .map((part) => part.text)
            .join("");
    return (sources: readonly string[]): string[] => {
        if (!hasCompiler()) return sources.map(plain);
        const output: string[] = [];
        const batch: string[] = [];
        let size = 0;
        const flush = () => {
            if (!batch.length) return;
            const rows = compute<(string | null)[]>("visibleText", batch, undefined, (result) => {
                if (result.some((row) => row !== null && typeof row !== "string"))
                    throw new EngineError("response", "Invalid visible text");
            });
            for (const [index, text] of batch.entries()) output.push(rows[index] ?? plain(text));
            batch.length = size = 0;
        };
        for (const source of sources) {
            if (source.length > 256 << 10 || !rustMarkdownSupported(source)) {
                flush();
                output.push(plain(source));
                continue;
            }
            if (batch.length === 256 || size + source.length > 256 << 10) flush();
            batch.push(source);
            size += source.length;
        }
        flush();
        return output;
    };
}
