import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { flattenTree, serializeManifest } from "../core/content-metadata.js";
import { docPath } from "../core/routing.js";
import { tocReference } from "../core/toc-library.js";
import { createCompiler } from "./compile.js";
import { exportEntries } from "./export.js";
import { parseManifestText, projectRoot, readManifest } from "./manifest.js";
import { rootPageSource } from "./root-page.js";

const roots: string[] = [];
const setup = (raw: string) => {
    const root = mkdtempSync(join(tmpdir(), "dooc-root-"));
    roots.push(root);
    writeFileSync(join(root, "book.dooc.yaml"), raw);
    return projectRoot(join(root, "book.dooc.yaml"));
};
afterEach(() => {
    for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true });
});

it.each([
    "docs: [chapter]",
    "- chapter",
    "center_contents: [{file: chapter.md}]",
    "document: {url: '', children: [{document: {url: chapter.md}}]}",
])("preserves child routes and former root sources through %s", (raw) => {
    const root = setup(raw);
    const state = rootPageSource(root);
    if ("error" in state) throw Error(state.error);
    expect(state.kind).toBe("contents");
    const next = rootPageSource(root, {
        revision: state.revision,
        kind: "markdown",
        url: "pages/start.md",
    });
    if ("error" in next) throw Error(next.error);
    expect(readFileSync(join(root, "pages/start.md"), "utf8")).toBe("");
    const manifest = readManifest(root);
    expect(manifest.errors).toEqual([]);
    const entries = flattenTree(parseManifestText(serializeManifest(manifest.tree, manifest)).tree);
    expect(entries.map((e) => docPath(entries, e.id))).toEqual(["/", "/chapter"]);
    expect(entries[0]?.url).toBe("pages/start.md");
    expect(
        rootPageSource(root, { revision: state.revision, kind: "markdown", url: "orphan.md" }),
    ).toMatchObject({ status: 409 });
    expect(existsSync(join(root, "orphan.md"))).toBe(false);
    writeFileSync(join(root, "pages/start.md"), "Edited");
    expect(
        rootPageSource(root, {
            revision: next.revision,
            kind: "contents",
            url: "book.dooc.yaml?library=toc&recursive=false",
        }),
    ).toMatchObject({ kind: "contents" });
    expect(readFileSync(join(root, "pages/start.md"), "utf8")).toBe("Edited");
});

it("resolves an embedded local manifest and validates table of contents options and targets", () => {
    const root = setup("document: {url: home.md, children: [{document: {url: sub/dooc.yaml}}]}");
    mkdirSync(join(root, "sub"));
    writeFileSync(join(root, "home.md"), "![Overview](sub/dooc.yaml?library=toc)");
    writeFileSync(
        join(root, "sub/dooc.yaml"),
        "document: {url: intro.md, children: [{document: {url: more.md}}]}",
    );
    writeFileSync(join(root, "sub/intro.md"), "![Parts](dooc.yaml?library=toc&recursive=false)");
    writeFileSync(join(root, "sub/more.md"), "# More");
    const result = createCompiler(root).compile();
    expect(result.errors).toEqual([]);
    expect(exportEntries(root).map((entry) => entry.name)).toEqual(
        expect.arrayContaining([
            "book.dooc.yaml",
            "home.md",
            "sub/dooc.yaml",
            "sub/intro.md",
            "sub/more.md",
        ]),
    );
    expect(result.docs.find((doc) => doc.file === "sub/intro.md")?.blocks[0]).toMatchObject({
        type: "pageContents",
        file: "sub/dooc.yaml",
        recursive: false,
    });
    writeFileSync(join(root, "home.md"), "![](missing.md?library=toc)");
    writeFileSync(join(root, "missing.md"), "Outside the page tree");
    expect(createCompiler(root).compile().errors.join(" ")).toContain("not in this document");
    expect(() => exportEntries(root)).toThrow("not in this document");
    for (const url of [
        "../other.md?library=toc",
        "home.md?library=toc&recursive=maybe",
        "home.md?library=toc#L1",
    ])
        expect(() => tocReference(url)).toThrow();
});
