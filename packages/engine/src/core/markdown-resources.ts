import type { Root } from "mdast";
import { visit } from "unist-util-visit";
import { compute, engineEnabled } from "./compute.js";
import { parseMdast, rustMarkdownSupported } from "./markdown.js";

export type ResourceEvent =
    | { type: "code"; line: number; lang?: string | null; meta?: string | null; value: string }
    | { type: "reference"; line: number; url: string; preview: boolean; alt?: string | null };

// Scans of an already compiled page use its tree. A standalone scan can keep
// the tree in Rust and transfer only the events needed by the resource index.
export function resourceEvents(source: string | Root): ResourceEvent[] {
    if (typeof source === "string" && engineEnabled("resources") && rustMarkdownSupported(source)) {
        const events = compute<ResourceEvent[]>("resources", source);
        if (events) return events;
    }
    const tree = typeof source === "string" ? parseMdast(source) : source;
    const events: ResourceEvent[] = [];
    const definitions = new Map<string, string>();
    visit(tree, "definition", (node) => {
        definitions.set(node.identifier, node.url);
    });
    visit(tree, (node) => {
        const line = node.position?.start.line ?? 1;
        if (node.type === "code") {
            events.push({
                type: "code",
                line,
                lang: node.lang,
                meta: node.meta,
                value: node.value,
            });
            return;
        }
        const url =
            node.type === "link" || node.type === "image"
                ? node.url
                : node.type === "linkReference" || node.type === "imageReference"
                  ? definitions.get(node.identifier)
                  : undefined;
        if (url !== undefined) {
            const preview = node.type === "image" || node.type === "imageReference";
            events.push({ type: "reference", line, url, preview, alt: preview ? node.alt : null });
        }
    });
    return events;
}
