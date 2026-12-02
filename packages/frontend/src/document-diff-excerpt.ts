import type { Root, RootContent } from "mdast";

export type Changed = (line: number) => boolean;

export const touches = (node: RootContent, changed: Changed): boolean => {
    if (!node.position) return false;
    for (let line = node.position.start.line; line <= node.position.end.line; line++)
        if (changed(line)) return true;
    return false;
};

/** Select the document structure needed to read the changed source lines on one side. */
export const markdownExcerpt = (tree: Root, changed: Changed, lines: readonly string[]) => {
    const nodes = new Map<RootContent, RootContent>();
    const sourceLines = new Set<number>();
    const listNumbers = new Map<number, number>();
    const headings: Extract<RootContent, { type: "heading" }>[] = [];
    const keepLines = (node: RootContent) => {
        if (node.position)
            for (let i = node.position.start.line; i <= node.position.end.line; i++)
                sourceLines.add(i);
    };
    const trim = (node: RootContent): RootContent => {
        if (node.type === "list") {
            if (node.ordered)
                node.children.forEach((item, i) => {
                    if (item.position)
                        listNumbers.set(item.position.start.line, (node.start ?? 1) + i);
                });
            return {
                ...node,
                children: node.children
                    .filter((item) => touches(item, changed))
                    .map((item) => ({
                        ...item,
                        children: item.children
                            .filter((child, i) => i === 0 || touches(child, changed))
                            .map((child, i) => {
                                if (i === 0 && child.type === "paragraph") keepLines(child);
                                return trim(child);
                            }) as typeof item.children,
                    })),
            };
        }
        if (node.type === "blockquote")
            return {
                ...node,
                children: node.children
                    .filter((child) => touches(child, changed))
                    .map(trim) as typeof node.children,
            };
        if (node.type === "table") {
            if (node.children[0]) {
                keepLines(node.children[0]);
                sourceLines.add((node.position?.start.line ?? 1) + 1);
            }
            return {
                ...node,
                children: node.children.filter((row, i) => i === 0 || touches(row, changed)),
            };
        }
        if (node.type === "code" && node.position) {
            const { start, end } = node.position;
            if (/^\s*(?:`{3,}|~{3,})/.test(lines[start.line - 1] ?? "")) {
                sourceLines.add(start.line);
                if (/^\s*(?:`{3,}|~{3,})\s*$/.test(lines[end.line - 1] ?? ""))
                    sourceLines.add(end.line);
            }
        }
        return node;
    };
    for (const node of tree.children) {
        if (node.type === "heading") {
            while ((headings.at(-1)?.depth ?? 0) >= node.depth) headings.pop();
            headings.push(node);
        }
        if (!touches(node, changed)) continue;
        for (const heading of headings) {
            nodes.set(heading, heading);
            keepLines(heading);
        }
        nodes.set(node, trim(node));
    }
    return { nodes, sourceLines, listNumbers };
};
