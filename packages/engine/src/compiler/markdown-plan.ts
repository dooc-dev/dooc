import type { Heading, Paragraph, RootContent, TableCell } from "mdast";
import type { Block, CalloutItem, ListItem } from "../core/blocks.js";
import { inlineToText } from "../core/markdown.js";
import type { BlockPlan, Inline, Item, MarkdownPlan } from "../core/markdown-plan.js";

// The response validator restricts callout plans to paragraphs and lists.
export function plannedCallout(plan: MarkdownPlan): CalloutItem[] {
    const unsupported = (): never => {
        throw new Error("Unexpected block in callout plan");
    };
    return plannedBlocks(plan, [], unsupported, unsupported) as CalloutItem[];
}

export function plannedBlocks(
    plan: MarkdownPlan,
    lines: number[],
    heading: (depth: Heading["depth"], text: string) => Block,
    host: (nodes: RootContent[], topLevel: boolean) => Block[],
) {
    const print = (value: Inline) =>
        typeof value === "string"
            ? value
            : inlineToText((plan.nodes[value] as Heading | Paragraph | TableCell).children);
    const item = (entry: Item): ListItem => {
        if ("blocks" in entry) return { blocks: convert(entry.blocks) };
        const text = entry.text.map(print).join("");
        return entry.children.length
            ? {
                  text,
                  children: entry.children.map(item),
                  ...(entry.ordered ? { ordered: true } : {}),
              }
            : text;
    };
    function convert(entries: BlockPlan[], topLevel = false): Block[] {
        const blocks: Block[] = [];
        for (const entry of entries) {
            if (entry.type === "host") {
                blocks.push(...host([plan.nodes[entry.index] as RootContent], topLevel));
                continue;
            }
            if (topLevel) lines.push(entry.line);
            switch (entry.type) {
                case "p":
                    blocks.push({ type: "p", text: print(entry.text) });
                    break;
                case "h":
                    blocks.push(heading(entry.level, print(entry.text)));
                    break;
                case "quote":
                    blocks.push({ type: "quote", blocks: convert(entry.blocks) });
                    break;
                case "table":
                    blocks.push({
                        type: "table",
                        headers: entry.headers.map(print),
                        rows: entry.rows.map((row) => row.map(print)),
                    });
                    break;
                case "list":
                    blocks.push({
                        type: "list",
                        items: entry.items.map(item),
                        ...(entry.ordered ? { ordered: true } : {}),
                    });
                    break;
            }
        }
        return blocks;
    }
    return convert(plan.blocks, true);
}
