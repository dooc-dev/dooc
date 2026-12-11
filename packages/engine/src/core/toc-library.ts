import { libraryReference, libraryUrl } from "./library-reference.js";

export const tocUrl = (file: string, recursive = true): string =>
    libraryUrl({ view: "toc", file, recursive });

export const tocReference = (url: string): { file: string; recursive: boolean } | undefined => {
    const ref = libraryReference(url);
    if (ref?.view === "toc") return { file: ref.file, recursive: ref.recursive };
};
