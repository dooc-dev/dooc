import { localFile } from "./files.js";
import type { MarkdownPage } from "./markdown.js";
import { type ResourceEvent, resourceEvents } from "./markdown-resources.js";
import { parseFileReference } from "./textfile.js";

export const subformatReferences = (
    tree: MarkdownPage | ResourceEvent[],
): { file: string; line: number }[] => {
    const references: { file: string; line: number }[] = [];
    for (const node of Array.isArray(tree) ? tree : resourceEvents(tree)) {
        if (node.type === "code") {
            if (node.lang?.toLowerCase() === "callouth")
                for (const ref of subformatReferences(resourceEvents(node.value)))
                    references.push({ ...ref, line: ref.line + node.line });
            continue;
        }
        const target = node.url;
        if (!target || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) continue;
        try {
            const file = parseFileReference(target, true).file.replace(/^(\.\/)+/, "");
            if (localFile(file)) references.push({ file, line: node.line });
        } catch {
            // Invalid references are reported by the compiler.
        }
    }
    return references;
};
