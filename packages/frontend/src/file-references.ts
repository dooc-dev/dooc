import type { Image } from "mdast";
import { visit } from "unist-util-visit";
import { parseFileEmbed } from "../../engine/src/core/file-embed.js";
import { manifestDirectory } from "../../engine/src/core/files.js";
import { contentLinks, embeddedImages, readMdast } from "../../engine/src/core/markdown.js";
import type { PreviewSettings } from "../../engine/src/core/previewers.js";
import { parseTermReference } from "../../engine/src/core/term-reference.js";

export interface FileReference {
    line: number;
    file: string;
    kind: "textfile" | "figure" | "html" | "term";
}

// One edit asks for the references of the same text several times: for the status marks,
// the embedded file editors and the preview states. Parsing is the expensive part.
const recent: {
    body: string;
    settings: PreviewSettings | undefined;
    origin: string | undefined;
    references: readonly FileReference[];
}[] = [];

/** Use the compiler's Markdown grammar so examples, escapes and URL encodings agree. */
export const fileReferences = (
    body: string,
    settings?: PreviewSettings,
    origin?: string,
    readTree = readMdast,
): readonly FileReference[] => {
    const known = recent.find(
        (entry) => entry.settings === settings && entry.origin === origin && entry.body === body,
    );
    if (known) return known.references;
    const references = parseFileReferences(readTree(body), settings, origin);
    recent.unshift({ body, settings, origin, references });
    recent.length = Math.min(recent.length, 4);
    return references;
};

const parseFileReferences = (
    root: ReturnType<typeof readMdast>,
    settings?: PreviewSettings,
    origin?: string,
): readonly FileReference[] => {
    const images = new Set(embeddedImages(root));
    const references: FileReference[] = [];
    for (const node of contentLinks(root)) {
        try {
            const file = parseTermReference(node.url);
            if (file) references.push({ line: node.position?.start.line ?? 1, file, kind: "term" });
        } catch {
            /* The compiler reports invalid paths. */
        }
    }
    visit(root, (node) => {
        if (node.type === "image" && images.has(node as Image)) {
            try {
                const { file, kind } = parseFileEmbed(node.url, settings);
                if (kind === "external" || kind === "toc" || kind === "link-graph") return;
                references.push({
                    line: node.position?.start.line ?? 1,
                    file: file.replace(/^(\.\/)+/, ""),
                    kind,
                });
            } catch {
                // The compiler reports invalid URLs; no editor should open for them.
            }
        }
    });
    return references
        .map((ref) => ({
            ...ref,
            file: manifestDirectory(origin) + ref.file,
        }))
        .sort((a, b) => a.line - b.line);
};

export interface FilePreview {
    state: "pending" | "loading" | "valid" | "error";
    message?: string;
}

/** An empty list means that this file compiled successfully. */
export type FilePreviewResults = Record<string, string[]>;
