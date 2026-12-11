import { type Document, isSeq, parseDocument } from "yaml";
import { flattenTree, isContentPage, pageUrlKind } from "../core/content-metadata.js";
import { docFile } from "../core/files.js";
import { libraryReference } from "../core/library-reference.js";
import { tocReference } from "../core/toc-library.js";
import { projectFilePath } from "./files.js";
import { createHash, existsSync, join, statSync, unlinkSync } from "./host.js";
import { hasContentsSource, manifestFile, parseManifestText, readManifest } from "./manifest.js";
import type { OpError } from "./ops.js";
import { readTextfile, writeTextfile } from "./textfile.js";

export type RootSource = {
    url: string;
    manifest: string;
    kind: "contents" | "markdown" | "url" | "collection";
    revision: string;
    id?: string;
};

export function rootPageSource(
    root: string,
    input?: { kind?: unknown; url?: unknown; revision?: unknown },
): RootSource | OpError {
    try {
        const file = manifestFile(root);
        const raw = existsSync(join(root, file)) ? readTextfile(root, file) : null;
        const manifest = readManifest(root);
        if (manifest.errors.length) return { status: 409, error: manifest.errors.join("\n") };
        const node = manifest.tree.find((entry) => entry.root);
        const url = node?.url ?? "";
        const revision = createHash("sha256")
            .update(raw ?? "")
            .digest("hex");
        const kind =
            node?.library === "toc" || tocReference(url)
                ? "contents"
                : node?.subformat || node?.library || node?.format
                  ? "collection"
                  : !url
                    ? "contents"
                    : pageUrlKind(url) === "content"
                      ? "markdown"
                      : "url";
        if (!input) return { url, kind, manifest: file, revision, id: node?.id };
        if (revision !== input.revision)
            return {
                status: 409,
                error: "The manifest changed. Open the root page settings again.",
            };
        if (typeof input.url !== "string") throw new Error("Expected a root page source");
        const next = input.url.trim();
        const type = pageUrlKind(next);
        if (
            !(input.kind === "contents" && (type === "index" || type === "toc")) &&
            !(input.kind === "markdown" && type === "content") &&
            !(input.kind === "url" && ["link", "redirect", "file", "link-graph"].includes(type))
        )
            throw new Error("Choose a matching root page source");
        const reference = libraryReference(next);
        if (reference && !hasContentsSource(manifest, file, reference.file, node?.id))
            throw new Error("Choose a Markdown page or a manifest in this document");
        if (
            type === "content" &&
            flattenTree(manifest.tree).some(
                (item) =>
                    !item.root && isContentPage(item) && docFile(item.id, manifest.files) === next,
            )
        )
            throw new Error("This Markdown file already has a sidebar entry");
        const path =
            type === "content" || type === "file" ? projectFilePath(root, next) : undefined;
        if (path && existsSync(path) && type === "content") readTextfile(root, next);
        if (path && type === "file" && !statSync(path, { throwIfNoEntry: false })?.isFile())
            throw new Error("Project file not found");
        const doc: Document = parseDocument(raw ?? 'document: {url: ""}');
        if (doc.has("document")) {
            for (const key of ["subformat", "library", "format"]) doc.deleteIn(["document", key]);
            doc.setIn(["document", "url"], next);
        } else {
            if (isSeq(doc.contents) || !doc.contents) {
                const children = doc.contents;
                doc.contents = doc.createNode({ docs: [] });
                if (children) doc.set("docs", children);
            }
            doc.set("root_url", next);
        }
        const content = doc.toString({ lineWidth: 0 });
        const parsed = parseManifestText(content, file);
        if (parsed.errors.length) throw new Error(parsed.errors.join("\n"));
        const created =
            path && type === "content" && !existsSync(path) && writeTextfile(root, next, "", null);
        try {
            if (!writeTextfile(root, file, content, raw))
                throw new Error("The manifest changed. Open the root page settings again.");
        } catch (error) {
            if (created && path && readTextfile(root, next) === "") unlinkSync(path);
            throw error;
        }
        return {
            kind: input.kind as RootSource["kind"],
            url: next,
            manifest: file,
            id: parsed.tree[0]?.id,
            revision: createHash("sha256").update(content).digest("hex"),
        };
    } catch (error) {
        return { status: 400, error: error instanceof Error ? error.message : String(error) };
    }
}
