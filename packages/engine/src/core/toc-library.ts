import { localFile } from "./files.js";
import { parseFileReference } from "./textfile.js";

export const tocUrl = (file: string, recursive = true): string =>
    file
        .split("/")
        .map((part) => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29"))
        .join("/") +
    "?library=toc" +
    (recursive ? "" : "&recursive=false");

export const tocReference = (url: string): { file: string; recursive: boolean } | undefined => {
    if (!url.includes("?") || /^(?:[a-z][\w+.-]*:|\/)/i.test(url)) return;
    const { file, query, range } = parseFileReference(url, true);
    const params = new URLSearchParams(query);
    if (!params.has("library")) return;
    if (
        params.get("library") !== "toc" ||
        params.getAll("library").length !== 1 ||
        [...params.keys()].some((key) => key !== "library" && key !== "recursive")
    )
        throw new Error("Use ?library=toc with an optional recursive parameter");
    const target = file.replace(/^(\.\/)+/, "");
    if (range !== undefined || !localFile(target) || !/(?:\.md|(?:^|[/.])dooc\.yaml)$/.test(target))
        throw new Error("A table of contents needs a local Markdown page or document manifest");
    const recursive = params.get("recursive") ?? "true";
    if (params.getAll("recursive").length > 1 || !["true", "false"].includes(recursive))
        throw new Error("recursive must be true or false");
    return { file: target, recursive: recursive === "true" };
};
