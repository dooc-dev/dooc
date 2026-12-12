import type { PhrasingContent, RootContent } from "mdast";
import { escapeHtml } from "../../engine/src/core/escape-html.js";
import { parseMdast, standaloneImages } from "../../engine/src/core/markdown.js";
import { CODE_TEMPLATES } from "../../engine/src/core/taxonomy.js";

const inlineTags: Partial<Record<PhrasingContent["type"], string>> = {
    emphasis: "em",
    strong: "strong",
    delete: "del",
};
const inline = (nodes: PhrasingContent[]): string =>
    nodes
        .map((node): string => {
            if (node.type === "text") return escapeHtml(node.value);
            if (node.type === "inlineCode") return `<code>${escapeHtml(node.value)}</code>`;
            if (node.type === "break") return "<br>";
            if (node.type === "image" || node.type === "imageReference")
                return escapeHtml(node.alt ?? "");
            if (!("children" in node)) return "";
            const text = inline(node.children);
            const tag = inlineTags[node.type];
            return tag ? `<${tag}>${text}</${tag}>` : text;
        })
        .join("");

const card = (lines?: number): string =>
    `<div class="reading-placeholder" aria-hidden="true"${lines ? ` style="--reading-rows:${Math.min(22, Math.max(5, lines))}"` : ""}></div>`;

// Only use the Markdown itself. Resolving file references or initializing viewers belongs to the full page.
const blocks = (nodes: RootContent[]): string =>
    nodes
        .map((node): string => {
            switch (node.type) {
                case "heading":
                    return `<h${node.depth}>${inline(node.children)}</h${node.depth}>`;
                case "paragraph": {
                    const images = standaloneImages(node);
                    return images.length
                        ? images.map(() => card()).join("")
                        : `<p>${inline(node.children)}</p>`;
                }
                case "list": {
                    const tag = node.ordered ? "ol" : "ul";
                    return `<${tag}>${node.children.map((item) => `<li>${blocks(item.children)}</li>`).join("")}</${tag}>`;
                }
                case "blockquote":
                    return `<blockquote>${blocks(node.children)}</blockquote>`;
                case "table":
                    return `<div class="data-table"><table>${node.children
                        .map((row, i) => {
                            const tag = i ? "td" : "th";
                            return `<tr>${row.children.map((cell) => `<${tag}>${inline(cell.children)}</${tag}>`).join("")}</tr>`;
                        })
                        .join("")}</table></div>`;
                case "code":
                    return node.lang &&
                        (Object.hasOwn(CODE_TEMPLATES, node.lang) || node.lang.startsWith("."))
                        ? card(node.value.split("\n").length)
                        : `<pre><code>${escapeHtml(node.value)}</code></pre>`;
                default:
                    return "";
            }
        })
        .join("");

export function readingLayout(markdown: string): string {
    const body = blocks(parseMdast(markdown).children);
    return body ? `<article class="reading-layout">${body}</article>` : "";
}
