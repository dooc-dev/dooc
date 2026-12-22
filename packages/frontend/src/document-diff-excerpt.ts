import type { Root, RootContent } from "mdast";

export type Changed = (line: number) => boolean;

export const touches = (node: RootContent, changed: Changed): boolean => {
    if (!node.position) return false;
    for (let line = node.position.start.line; line <= node.position.end.line; line++)
        if (changed(line)) return true;
    return false;
};

/** Keep the original tree and line positions so each card can reveal its full file. */
export const markdownExcerpt = (tree: Root, changed: Changed, lines: readonly string[]) => {
    const nodes = new Set<RootContent>();
    const sourceLines = new Set<number>();
    const headings: Extract<RootContent, { type: "heading" }>[] = [];
    const keep = (node: RootContent) => {
        nodes.add(node);
        if (node.position)
            for (let i = node.position.start.line; i <= node.position.end.line; i++)
                sourceLines.add(i);
    };
    const select = (node: RootContent) => {
        if (!touches(node, changed)) return;
        nodes.add(node);
        if (node.type === "list") {
            for (const item of node.children) {
                if (!touches(item, changed)) continue;
                nodes.add(item);
                const first = item.children[0];
                if (first?.type === "paragraph") keep(first);
                item.children.forEach(select);
            }
        } else if (node.type === "blockquote") node.children.forEach(select);
        else if (node.type === "table") {
            if (node.children[0]) {
                keep(node.children[0]);
                sourceLines.add((node.position?.start.line ?? 1) + 1);
            }
            node.children.forEach(select);
        } else if (node.type === "code" && node.position) {
            const { start, end } = node.position;
            if (/^\s*(?:`{3,}|~{3,})/.test(lines[start.line - 1] ?? "")) {
                sourceLines.add(start.line);
                if (/^\s*(?:`{3,}|~{3,})\s*$/.test(lines[end.line - 1] ?? ""))
                    sourceLines.add(end.line);
            }
        }
    };
    for (const node of tree.children) {
        if (node.type === "heading") {
            while ((headings.at(-1)?.depth ?? 0) >= node.depth) headings.pop();
            headings.push(node);
        }
        select(node);
        if (nodes.has(node)) headings.forEach(keep);
    }
    return { nodes, sourceLines };
};
