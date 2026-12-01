import { localFile } from "./files.js";
import { formatReference, parseFormatQuery } from "./format-collections.js";
import { type PreviewSettings, resolvePreviewer } from "./previewers.js";
import { parseSubformatQuery, type SubformatEmbedOptions } from "./subformats.js";
import { parseFileReference } from "./textfile.js";
import { tocReference } from "./toc-library.js";

/** Local visual links share the same asset catalog as image embeds. */
export const parseFigureLink = (source: string): { file: string; fragment: string } | undefined => {
    if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(source)) return undefined;
    const path = decodeURIComponent(source.split(/[?#]/)[0] ?? "");
    if (!/\.(svg|html|png|webp|gif|mp4|webm|jpe?g|pdf|dxf)$/i.test(path)) return undefined;
    const ref = parseFileReference(source);
    const file = ref.file.replace(/^(\.\/)+/, "");
    if (!localFile(file)) throw new Error("Figure links require a file inside the docs root");
    return { file, fragment: ref.range?.slice(1) ?? "" };
};

/** Line fragments show source code; visual assets use the existing figures/ catalog. */
export const parseFileEmbed = (
    source: string,
    settings?: PreviewSettings,
): {
    file: string;
    range?: string;
    tableMode?: "header";
    embed?: SubformatEmbedOptions;
    recursive?: boolean;
    kind: "textfile" | "figure" | "html" | "external" | "toc";
} => {
    if (/^https?:\/\//i.test(source)) {
        const url = new URL(source);
        if (url.username || url.password)
            throw new Error("Embed URLs must not contain credentials");
        return { file: source, kind: "external" };
    }
    const toc = tocReference(source);
    if (toc) return { ...toc, kind: "toc" };
    const { query, ...ref } = parseFileReference(source, true);
    if (formatReference(ref.file) !== undefined) {
        if (ref.range) throw new Error("Format collections do not support line ranges");
        return { ...ref, kind: "textfile", embed: parseFormatQuery(query ?? "") };
    }
    if (query !== undefined) {
        if (ref.range) throw new Error("Subformat parameters cannot be combined with line ranges");
        return { ...ref, kind: "textfile", embed: parseSubformatQuery(query) };
    }
    const previewer = resolvePreviewer(source, settings);
    if (ref.range === "#H") {
        if (previewer !== "table") throw new Error("#H requires a CSV or TSV file");
        return {
            file: ref.file,
            tableMode: "header",
            kind: "textfile",
        };
    }
    if (
        ref.range !== undefined ||
        (previewer !== "image" &&
            previewer !== "html" &&
            previewer !== "video" &&
            previewer !== "pdf" &&
            previewer !== "dxf")
    )
        return { ...ref, kind: "textfile" };
    const file = ref.file.replace(/^(\.\/)+/, "");
    if (!localFile(file))
        throw new Error("Visual previews require a local file inside the docs root");
    return { file, kind: previewer === "html" ? "html" : "figure" };
};
