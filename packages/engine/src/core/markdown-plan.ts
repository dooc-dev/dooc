import type { Heading, Root, RootContent } from "mdast";
import { EngineError } from "./compute.js";
import { type ResourceScan, validateScan } from "./resource-scan.js";

// Numbers refer to the original node when inline content needs the canonical
// printer. File embeds and semantic fences retain the host's existing policy.
export type Inline = number | string;
export type Item = { blocks: BlockPlan[] } | { text: Inline[]; children: Item[]; ordered: boolean };
export type BlockPlan = { line: number } & (
    | { type: "host"; index: number }
    | { type: "p"; text: Inline }
    | { type: "h"; level: Heading["depth"]; text: Inline }
    | { type: "list"; items: Item[]; ordered: boolean }
    | { type: "quote"; blocks: BlockPlan[] }
    | { type: "table"; headers: Inline[]; rows: Inline[][] }
);

type MarkdownNode = Root | RootContent;

interface Analysis {
    count: number;
    scan: ResourceScan;
    blocks: BlockPlan[];
    checks: (string | { index: number; top: boolean })[];
    embeds: number[];
    links: number[];
    prose: (number | { text: string; line: number; column: number })[];
}

export type MarkdownPlan = Analysis & { type: "plan"; nodes: MarkdownNode[] };
export type WirePlan = Analysis & { fragments: [number, RootContent][] };

// The Rust mdast serializer omits absent fields that remark exposes as null.
export function restoreFields(node: MarkdownNode, nodes?: MarkdownNode[]) {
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

function invalid(): never {
    throw new EngineError("response", "Invalid Markdown plan");
}

// Fragments are disjoint and sorted by preorder. Re-enumerate the descendants
// of a retained paragraph once so nested links can use the same objects.
export function restorePlan(
    { fragments, ...analysis }: WirePlan,
    source: string,
    callout = false,
): MarkdownPlan {
    const { count, scan, checks, embeds, links, prose, blocks } = analysis;
    if (
        !Number.isSafeInteger(count) ||
        count < 1 ||
        count > 100_000 ||
        ![fragments, checks, embeds, links, prose, blocks].every(Array.isArray)
    )
        invalid();
    validateScan(scan, source);
    const nodes: MarkdownNode[] = [];
    for (const pair of fragments) {
        if (!Array.isArray(pair) || pair.length !== 2) invalid();
        const [index, node] = pair;
        if (
            !Number.isSafeInteger(index) ||
            index < 1 ||
            index < nodes.length ||
            index >= count ||
            !node
        )
            invalid();
        nodes.length = index;
        restoreFields(node, nodes);
        if (nodes.length > count) invalid();
    }
    const kind = (index: number) => {
        const node = nodes[index];
        if (!Number.isInteger(index) || !node) invalid();
        return node.type;
    };
    for (const check of checks) {
        if (typeof check === "string") continue;
        if (
            typeof check?.top !== "boolean" ||
            !["code", "link", "image"].includes(kind(check.index))
        )
            invalid();
    }
    for (const i of embeds) if (kind(i) !== "image") invalid();
    for (const i of links) if (!["link", "code"].includes(kind(i))) invalid();
    for (const part of prose) {
        if (
            typeof part === "number"
                ? kind(part) !== "code"
                : typeof part?.text !== "string" ||
                  !Number.isSafeInteger(part.line) ||
                  !Number.isSafeInteger(part.column)
        )
            invalid();
    }
    const inline = (value: Inline) =>
        typeof value === "string" || ["heading", "paragraph", "tableCell"].includes(kind(value));
    const item = (value: Item): boolean =>
        "blocks" in value
            ? !callout && value.blocks.every(validBlock)
            : value.text.every(inline) &&
              value.children.every(item) &&
              typeof value.ordered === "boolean";
    function validBlock(block: BlockPlan): boolean {
        if (!Number.isInteger(block?.line) || block.line < 1) return false;
        if (callout && block.type !== "p" && block.type !== "list") return false;
        switch (block.type) {
            case "host":
                return ["code", "paragraph"].includes(kind(block.index));
            case "p":
                return inline(block.text);
            case "h":
                return (
                    Number.isInteger(block.level) &&
                    block.level >= 1 &&
                    block.level <= 6 &&
                    inline(block.text)
                );
            case "list":
                return typeof block.ordered === "boolean" && block.items.every(item);
            case "quote":
                return block.blocks.every(validBlock);
            case "table":
                return block.headers.every(inline) && block.rows.every((row) => row.every(inline));
            default:
                return false;
        }
    }
    if (!blocks.every(validBlock)) invalid();
    if (callout && (embeds.length || links.some((i) => kind(i) !== "link"))) invalid();
    return { ...analysis, type: "plan", nodes };
}
