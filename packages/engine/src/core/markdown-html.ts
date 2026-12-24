// The HTML subset accepted inside Markdown pages. The parser keeps raw html nodes so source edits and
// formatting stay verbatim; validation, blocks and inline segments pair the tags here. Renderers
// rebuild markup from these checked values and never copy the source.
import type { Html, Image, Link, Node, PhrasingContent, Root, RootContent } from "mdast";
import { visit } from "unist-util-visit";

const BLOCK_ATTRIBUTES: Record<string, readonly string[]> = {
    div: ["align"],
    p: ["align"],
    h1: ["align"],
    h2: ["align"],
    h3: ["align"],
    h4: ["align"],
    h5: ["align"],
    h6: ["align"],
    details: ["open"],
    summary: [],
};
const INLINE_ATTRIBUTES: Record<string, readonly string[]> = {
    a: ["href"],
    img: ["src", "alt", "width", "height"],
    picture: [],
    source: ["media", "srcset"],
    br: [],
    sub: [],
    sup: [],
    kbd: [],
    b: [],
    strong: [],
    i: [],
    em: [],
};
const ATTRIBUTES: Record<string, readonly string[]> = { ...BLOCK_ATTRIBUTES, ...INLINE_ATTRIBUTES };
const VOID = new Set(["br", "img", "source"]);
const TAG_SOURCE = new RegExp(
    `<(?:!--|/?(?:${Object.keys(ATTRIBUTES).join("|")})(?=[\\s/>]))`,
    "i",
);

/** Pages with these tags use the host grammar; the compiler engine only knows plain Markdown. */
export const hasMarkup = (source: string): boolean =>
    source.includes("<") && TAG_SOURCE.test(source);

export interface MarkupElement {
    type: "element";
    tag: string;
    attributes: Record<string, string>;
    children: MarkupNode[];
    /** The html nodes holding the tags, used to print inline content again. */
    line: number;
}
export type MarkupNode = MarkupElement | Exclude<RootContent, Html>;

interface Attribute {
    value: string;
    /** Range of the raw value in the html node. */
    from: number;
    to: number;
}
type Token =
    | { type: "text"; value: string; at: number }
    | { type: "open"; tag: string; attributes: Record<string, Attribute>; at: number }
    | { type: "close"; tag: string; at: number };

const ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: "\u00a0",
    middot: "·",
};
const decode = (text: string): string =>
    text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (source, dec, hex, name) => {
        if (name) return ENTITIES[name] ?? source;
        const code = dec ? Number(dec) : Number.parseInt(hex, 16);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
            ? String.fromCodePoint(code)
            : source;
    });

const unsupported = 'html is outside the dialect (put "<" inside backticks or escape it as "\\<")';

function tokenize(source: string): Token[] {
    const tokens: Token[] = [];
    let at = 0;
    while (at < source.length) {
        if (source[at] !== "<") {
            const next = source.indexOf("<", at);
            const end = next < 0 ? source.length : next;
            tokens.push({ type: "text", value: decode(source.slice(at, end)), at });
            at = end;
            continue;
        }
        if (source.startsWith("<!--", at)) {
            const end = source.indexOf("-->", at + 4);
            if (end < 0) throw new Error("html comment is not closed");
            at = end + 3;
            continue;
        }
        const name = /^<(\/?)([a-z][a-z\d]*)(?=[\s/>])/i.exec(source.slice(at, at + 16));
        const tag = name?.[2]?.toLowerCase() ?? "";
        if (!name || !Object.hasOwn(ATTRIBUTES, tag)) throw new Error(unsupported);
        const start = at;
        at += name[0].length;
        const attributes: Record<string, Attribute> = {};
        for (;;) {
            while (/\s/.test(source[at] ?? "")) at++;
            if (source[at] === "/" && source[at + 1] === ">") at++;
            if (source[at] === ">") {
                at++;
                break;
            }
            const rest = /[^\s=/>"'<]+/y;
            rest.lastIndex = at;
            const attribute = rest.exec(source)?.[0].toLowerCase();
            if (!attribute || name[1]) throw new Error(unsupported);
            if (!ATTRIBUTES[tag]?.includes(attribute))
                throw new Error(`html attribute "${attribute}" is not allowed on <${tag}>`);
            if (Object.hasOwn(attributes, attribute))
                throw new Error(`html attribute "${attribute}" is repeated on <${tag}>`);
            at += attribute.length;
            if (source[at] !== "=") {
                attributes[attribute] = { value: "", from: at, to: at };
                continue;
            }
            const quote = source[at + 1];
            const end = quote === '"' || quote === "'" ? source.indexOf(quote, at + 2) : -1;
            if (end < 0) throw new Error(`html attribute "${attribute}" needs a quoted value`);
            attributes[attribute] = {
                value: decode(source.slice(at + 2, end)),
                from: at + 2,
                to: end,
            };
            at = end + 1;
        }
        tokens.push(
            name[1]
                ? { type: "close", tag, at: start }
                : { type: "open", tag, attributes, at: start },
        );
    }
    return tokens;
}

const lineOf = (node: Node, offset = 0): number =>
    (node.position?.start.line ?? 1) +
    ("value" in node ? (String(node.value).slice(0, offset).match(/\n/g)?.length ?? 0) : 0);

export class MarkupError extends Error {
    readonly line: number;
    constructor(line: number, message: string) {
        super(message);
        this.line = line;
    }
}

export const isBlockTag = (tag: string): boolean => Object.hasOwn(BLOCK_ATTRIBUTES, tag);

const isElement = (node: MarkupNode, tag?: string): node is MarkupElement =>
    node.type === "element" && (!tag || node.tag === tag);
const isSpace = (node: MarkupNode): boolean => node.type === "text" && !node.value.trim();
const isInline = (node: MarkupNode): boolean =>
    node.type === "element"
        ? !isBlockTag(node.tag)
        : ["text", "inlineCode", "link", "image", "strong", "emphasis"].includes(node.type);

function checkElement(element: MarkupElement, parent: MarkupElement | undefined) {
    const { tag, attributes, children, line } = element;
    const fail = (message: string): never => {
        throw new MarkupError(line, `html <${tag}> ${message}`);
    };
    if ("align" in attributes && !/^(?:left|center|right)$/.test(attributes.align as string))
        fail('requires align to be "left", "center" or "right"');
    if (tag === "a" && !attributes.href) fail("requires href");
    if (tag === "summary" && parent?.tag !== "details") fail("must be inside <details>");
    if (tag === "source") {
        if (parent?.tag !== "picture") fail("must be inside <picture>");
        if (!/^\(prefers-color-scheme:\s*(?:light|dark)\)$/.test(attributes.media ?? ""))
            fail("requires a prefers-color-scheme media query");
        if (!attributes.srcset || /[\s,]/.test(attributes.srcset)) fail("requires one srcset URL");
    }
    if (tag === "img") {
        if (!attributes.src) fail("requires src");
        for (const size of ["width", "height"])
            if (size in attributes && !/^[1-9]\d{0,3}$/.test(attributes[size] as string))
                fail(`requires ${size} in pixels`);
    }
    if (tag === "picture") {
        const content = children.filter((child) => !isSpace(child));
        if (
            content.filter((child) => isElement(child, "img")).length !== 1 ||
            !content.every((child) => isElement(child, "img") || isElement(child, "source"))
        )
            fail("requires one <img> and optional <source> elements");
    } else if (tag === "details") {
        const [first, ...rest] = children.filter((child) => !isSpace(child));
        if (
            !first ||
            !isElement(first, "summary") ||
            rest.some((child) => isElement(child, "summary"))
        )
            fail("must start with one <summary>");
    } else if (tag !== "div" && !children.every(isInline)) fail("can only contain inline content");
}

/** Pair tags across siblings. Throws MarkupError for anything outside the accepted subset. */
export function markupTree(nodes: readonly RootContent[], inline = false): MarkupNode[] {
    const root: MarkupNode[] = [];
    const stack: MarkupElement[] = [];
    const add = (node: MarkupNode) => (stack.at(-1)?.children ?? root).push(node);
    for (const node of nodes) {
        if (node.type !== "html") {
            add(node);
            continue;
        }
        let tokens: Token[];
        try {
            tokens = tokenize(node.value);
        } catch (error) {
            throw new MarkupError(lineOf(node), (error as Error).message);
        }
        for (const token of tokens) {
            const line = lineOf(node, token.at);
            if (token.type === "text") {
                add({ type: "text", value: token.value.replace(/[ \t\r\n]+/g, " ") });
            } else if (token.type === "open") {
                if (inline && isBlockTag(token.tag))
                    throw new MarkupError(line, `html <${token.tag}> must start its own block`);
                const element: MarkupElement = {
                    type: "element",
                    tag: token.tag,
                    attributes: Object.fromEntries(
                        Object.entries(token.attributes).map(([name, { value }]) => [name, value]),
                    ),
                    children: [],
                    line,
                };
                add(element);
                if (stack.length > 32) throw new MarkupError(line, "html is nested too deeply");
                if (VOID.has(token.tag)) checkElement(element, stack.at(-1));
                else stack.push(element);
            } else {
                const element = stack.pop();
                if (element?.tag !== token.tag)
                    throw new MarkupError(line, `html </${token.tag}> has no matching opening tag`);
                checkElement(element, stack.at(-1));
            }
        }
    }
    const open = stack.at(-1);
    if (open) throw new MarkupError(open.line, `html <${open.tag}> is not closed`);
    return root;
}

const isParent = (node: Node): node is Node & { children: RootContent[] } =>
    "children" in node && Array.isArray(node.children);

/** Every problem in a page's HTML, one per group of siblings. */
export function markupErrors(root: Root): MarkupError[] {
    const errors: MarkupError[] = [];
    visit(root, (node) => {
        if (!isParent(node) || !node.children.some((child) => child.type === "html")) return;
        try {
            markupTree(node.children, node.type !== "root" && node.type !== "blockquote");
        } catch (error) {
            if (!(error instanceof MarkupError)) throw error;
            errors.push(error);
        }
    });
    return errors;
}

const attribute = (name: string, value: string) =>
    ` ${name}="${value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")}"`;

/** Inline elements as Markdown nodes, for blocks that carry their text as Markdown source. */
export const phrasing = (nodes: readonly MarkupNode[]): PhrasingContent[] =>
    nodes.flatMap((node): PhrasingContent[] => {
        if (node.type !== "element") return [node as PhrasingContent];
        const open = `<${node.tag}${Object.entries(node.attributes)
            .map(([name, value]) => attribute(name, value))
            .join("")}>`;
        return [
            { type: "html", value: open },
            ...phrasing(node.children),
            ...(VOID.has(node.tag) ? [] : [{ type: "html" as const, value: `</${node.tag}>` }]),
        ];
    });

/** Split block content into inline runs and blocks, dropping the whitespace between tags. */
export function markupRuns(nodes: readonly MarkupNode[]): (MarkupNode | MarkupNode[])[] {
    const runs: (MarkupNode | MarkupNode[])[] = [];
    let run: MarkupNode[] = [];
    const flush = () => {
        while (run[0] && isSpace(run[0])) run.shift();
        while (run.length && isSpace(run.at(-1) as MarkupNode)) run.pop();
        if (run.length) runs.push(run);
        run = [];
    };
    for (const node of nodes) {
        if (isInline(node)) run.push(node);
        else {
            flush();
            runs.push(node);
        }
    }
    flush();
    return runs;
}

export interface MarkupReference {
    kind: "image" | "link";
    url: string;
    alt: string;
    node: Html;
    /** Range of the URL inside the html node. */
    from: number;
    to: number;
}

/** URLs in HTML attributes. Malformed nodes are reported by validation and have no references. */
export function markupReferences(node: Html): MarkupReference[] {
    let tokens: Token[];
    try {
        tokens = tokenize(node.value);
    } catch {
        return [];
    }
    return tokens.flatMap((token): MarkupReference[] => {
        if (token.type !== "open") return [];
        const { href, src, srcset, alt } = token.attributes;
        const target = href ?? src ?? srcset;
        if (!target?.value) return [];
        return [
            {
                kind: href ? "link" : "image",
                url: target.value,
                alt: alt?.value ?? "",
                node,
                from: target.from,
                to: target.to,
            },
        ];
    });
}

export const markupLinks = (node: Html): Link[] =>
    markupReferences(node)
        .filter((ref) => ref.kind === "link")
        .map(({ url }) => ({ type: "link", url, children: [], position: node.position }));

/** Formats shown by an img element. Other visual files need a standalone preview. */
export const isMarkupImage = (file: string): boolean => /\.(?:svg|png|webp|gif|jpe?g)$/i.test(file);

export function markupImages(root: Root): Image[] {
    const images: Image[] = [];
    visit(root, "html", (node) => {
        for (const { kind, url, alt } of markupReferences(node))
            if (kind === "image") images.push({ type: "image", url, alt, position: node.position });
    });
    return images;
}
