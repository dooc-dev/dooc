import type { Link } from "mdast";
import { visit } from "unist-util-visit";
import type { CalloutItem } from "../core/blocks.js";
import { engineEnabled } from "../core/compute.js";
import { parseFigureLink } from "../core/file-embed.js";
import {
    analyzeCallout,
    analyzeCallouts,
    contentLinks,
    inlineToText,
    listItems,
    rustMarkdownSupported,
} from "../core/markdown.js";
import { isReferenceUrl, parseDocLink } from "../core/routing.js";
import { parseTermReference } from "../core/term-reference.js";
import { plannedCallout } from "./markdown-plan.js";
import { prepareSources, withinRead } from "./read-scope.js";

const key = (source: string) => `callout\0${source}`;
export const readCallout = (source: string) =>
    withinRead(key(source), () => analyzeCallout(source));

export function prepareCallouts(sources: string[]) {
    if (engineEnabled("markdown"))
        prepareSources(sources, key, rustMarkdownSupported, analyzeCallouts);
}

export function parseCallout(source: string) {
    const root = readCallout(source);
    const errors: { line: number; message: string }[] = [];
    const checkLink = (node: Link) => {
        const line = (node.position?.start.line ?? 1) - 1;
        try {
            if (!isReferenceUrl(node.url))
                throw new Error("links require a local reference, HTTP(S) URL or email address");
            if (!node.url || node.url.startsWith("doc:"))
                throw new Error("Use a Markdown file link");
            parseDocLink(node.url);
            parseFigureLink(node.url);
            parseTermReference(node.url);
        } catch (error) {
            errors.push({
                line,
                message: error instanceof Error ? error.message : String(error),
            });
        }
    };
    if (!(root.type === "plan" ? root.blocks : root.children).length)
        errors.push({ line: 0, message: "callout is empty" });
    if (root.type === "plan") {
        for (const link of contentLinks(root)) checkLink(link);
        return { body: plannedCallout(root), errors };
    }

    const allowed = new Set([
        "root",
        "paragraph",
        "text",
        "inlineCode",
        "link",
        "strong",
        "emphasis",
        "list",
        "listItem",
    ]);

    visit(root, (node, _index, parent) => {
        const line = (node.position?.start.line ?? 1) - 1;
        if (
            !allowed.has(node.type) ||
            (parent?.type === "listItem" && node.type !== "paragraph" && node.type !== "list")
        )
            errors.push({
                line,
                message: "use paragraphs and lists with text, code, or links",
            });
        if (node.type === "link") checkLink(node);
    });
    const body = root.children.flatMap((node): CalloutItem[] =>
        node.type === "paragraph"
            ? [{ type: "p", text: inlineToText(node.children) }]
            : node.type === "list"
              ? [
                    {
                        type: "list",
                        items: listItems(node),
                        ...(node.ordered ? { ordered: true } : {}),
                    },
                ]
              : [],
    );
    return { body, errors };
}
