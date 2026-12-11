import { expect, it } from "vitest";
import { parse } from "yaml";
import { flattenTree, parseManifest } from "./content-metadata.js";
import { type DownloadContent, downloadManifest, downloadSelection } from "./download-selection.js";
import { docHref, documentPathErrors } from "./routing.js";

it("reopens promoted pages with identical filenames and follows redirects to their new path", () => {
    const pages = [
        { id: "root", title: "Handbook", path: "/" },
        { id: "first", parent: "root", title: "First", path: "/First" },
        {
            id: "left",
            parent: "first",
            title: "First guide",
            path: "/First/guide",
            source: "first/guide.md",
        },
        { id: "second", parent: "root", title: "Second", path: "/Second" },
        {
            id: "right",
            parent: "second",
            title: "Second guide",
            path: "/Second/guide",
            source: "second/guide.md",
        },
        {
            id: "jump",
            parent: "root",
            title: "Jump",
            path: "/Jump",
            url: "/Second/guide#details",
            destination: "/Second/guide#details",
        },
    ];
    const content: DownloadContent = {
        pages,
        parts: Object.fromEntries(
            pages.map((page) => [
                page.id,
                {
                    html: "",
                    files: page.source ? [page.source] : [],
                    references: page.id === "jump" ? ["right"] : [],
                },
            ]),
        ),
        files: {},
        subformats: [],
        language: "eng",
        contentsTitle: "Contents",
        referencesTitle: "References",
        fonts: [],
        shell: "",
    };
    for (const ids of [
        ["right", "left", "jump"],
        ["left", "jump"],
    ]) {
        const selected = downloadSelection(content, new Set(ids));
        const manifest = parseManifest(parse(downloadManifest(content, selected)));
        const entries = flattenTree(manifest.tree);
        expect(manifest.errors).toEqual([]);
        expect(documentPathErrors(entries)).toEqual([]);
        expect(entries.filter((entry) => entry.file).map((entry) => entry.file)).toEqual([
            "first/guide.md",
            "second/guide.md",
        ]);
        const target = entries.find((entry) => entry.title === "Second guide");
        const jump = entries.find((entry) => entry.title === "Jump");
        expect(jump?.url).toBe(`${docHref(entries, target?.id ?? "")}#details`);
    }
});
