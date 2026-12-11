import { localFile } from "./files.js";
import { termFileUrl } from "./term-reference.js";
import { parseFileReference } from "./textfile.js";

export type PageLibraryReference =
    | { view: "toc"; file: string; recursive: boolean }
    | { view: "link-graph"; file: string };

export const libraryUrl = (ref: PageLibraryReference): string =>
    `${termFileUrl(ref.file)}?library=${ref.view}${ref.view === "toc" && !ref.recursive ? "&recursive=false" : ""}`;

export const missingLibrarySource = (view: PageLibraryReference["view"], file: string): string =>
    `${view === "toc" ? "Table of contents" : "Link graph"} source is not in this document: ${file}`;

export const libraryReference = (url: string): PageLibraryReference | undefined => {
    if (!url.includes("?") || /^(?:[a-z][\w+.-]*:|\/)/i.test(url)) return;
    const { file, query, range } = parseFileReference(url, true);
    const params = new URLSearchParams(query);
    if (!params.has("library")) return;
    const view = params.get("library");
    if (
        (view !== "toc" && view !== "link-graph") ||
        params.getAll("library").length !== 1 ||
        [...params.keys()].some(
            (key) => key !== "library" && !(view === "toc" && key === "recursive"),
        )
    )
        throw new Error(
            "Use ?library=link-graph or ?library=toc with an optional recursive parameter",
        );
    const target = file.replace(/^(\.\/)+/, "");
    if (range !== undefined || !localFile(target) || !/(?:\.md|(?:^|[/.])dooc\.yaml)$/.test(target))
        throw new Error(
            `A ${view === "toc" ? "table of contents" : "link graph"} needs a local Markdown page or document manifest`,
        );
    if (view === "link-graph") return { view, file: target };
    const recursive = params.get("recursive") ?? "true";
    if (params.getAll("recursive").length > 1 || !["true", "false"].includes(recursive))
        throw new Error("recursive must be true or false");
    return { view, file: target, recursive: recursive === "true" };
};
