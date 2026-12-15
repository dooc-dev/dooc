import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { compileDraft, compileSite, createCompiler } from "../../engine/src/compiler/compile.js";
import { exportEntries } from "../../engine/src/compiler/export.js";
import { rebaseFileLinks } from "../../engine/src/compiler/files.js";
import { readFormatCollection } from "../../engine/src/compiler/format-collections.js";
import { blocksHtml } from "../../engine/src/core/html.js";
import { buildBundle } from "./build.js";
import { pageDataResponse, resourcesMain, siteFrom } from "./serve.js";

vi.mock("./serve.js", async (original) => ({
    ...(await original<typeof import("./serve.js")>()),
    bundleClient: vi.fn().mockResolvedValue("/* collection runtime */"),
}));
const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const fixture = () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-format-traits-"));
    roots.push(root);
    const write = (file: string, text: string) => {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), text);
    };
    write(
        "dooc.yaml",
        "system:\n  format:\n    ts: {codeblock: false}\ndocument: {title: Formats, url: guide.md}\n",
    );
    const source =
        "![](format/media/images?view=grid&columns=2&rows=1&folder=assets)\n\n```ts\nconst excludedInline = 1;\n```\n";
    write("guide.md", source);
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>';
    for (const file of ["assets/a.svg", "assets/nested/b.svg", "assets-other/c.svg"])
        write(file, svg);
    write("src/example.ts", "export const visibleFile = 1;\n");
    return { root, write, source, svg };
};

it("compiles reusable trait views with native previews, folder boundaries and source dependencies", () => {
    const { root } = fixture();
    const compiled = compileSite(root);
    expect(compiled.errors).toEqual([]);
    const block = compiled.docs[0]?.blocks[0];
    expect(block).toMatchObject({
        type: "code",
        embed: { view: "grid", columns: 2, rows: 1 },
        subformat: { resource: true },
    });
    if (block?.type !== "code") throw new Error("Expected a collection block");
    expect(block.subformat?.records.map((record) => record.file)).toEqual([
        "assets/a.svg",
        "assets/nested/b.svg",
    ]);
    expect(compiled.sources.get("guide.md")?.referencedFiles).toEqual([
        "assets/a.svg",
        "assets/nested/b.svg",
    ]);
    const html = blocksHtml([block], {
        figures: new Map(compiled.figures.map((figure) => [figure.name, figure])),
        terms: [],
    });
    expect(html).toContain("data-format-previews");
    expect(html).toContain("data-format-collection");
    expect(html).toContain("<iframe");
    expect(
        readFormatCollection(root, "codes/ts").records.map((record) => record.data.kind),
    ).toEqual(["file"]);
    expect(
        readFormatCollection(root, "images", { filters: [["folder", "assets", "eq"]] }).records,
    ).toHaveLength(1);
    expect(
        readFormatCollection(root, "media", { filters: [["traits", "diagrams", "contains"]] })
            .records,
    ).toHaveLength(3);
});

it("keeps inline and standalone terms inside the requested collection folder", () => {
    const { root, write } = fixture();
    const term = "name: Editor\ndefinition: A document editor.";
    const example = `# Example\n\n\`\`\`termth\n${term}\n\`\`\`\n`;
    write("assets/entry.termth", term);
    write("assets/nested/guide.md", example);
    write("assets-other/guide.md", example);
    write("elsewhere.termth", term);
    const records = readFormatCollection(root, "termth", { folder: "assets" }).records;
    expect(records.map(({ data }) => [data.file, data.kind, data.line])).toEqual([
        ["assets/entry.termth", "file", 1],
        ["assets/nested/guide.md", "codeblock", 3],
    ]);
    expect(readFormatCollection(root, "termth").records).toHaveLength(4);
});

it("refreshes collections and unsaved code previews while preserving virtual references", () => {
    const { root, write, svg, source } = fixture();
    const compiler = createCompiler(root);
    compiler.compile();
    write("assets/new.svg", svg);
    const block = compiler.compile().docs[0]?.blocks[0];
    expect(block?.type === "code" && block.subformat?.records).toHaveLength(3);
    const draft = compileDraft(
        {
            root,
            docs: [],
            figures: new Map(),
            textfiles: new Map([["src/example.ts", "const draft = true;"]]),
        },
        "guide.md",
        "![](format/codes/ts)",
    );
    expect(JSON.stringify(draft)).toContain("const draft = true;");
    expect(rebaseFileLinks(source, "child/dooc.yaml")).toBe(source);
});

it("uses fence aliases when a Format page has no matching literal extension", () => {
    const { root, write } = fixture();
    write("dooc.yaml", "document: {format: typescript}\n");
    expect(readFormatCollection(root, "typescript").records.map((record) => record.file)).toEqual([
        "guide.md",
        "src/example.ts",
    ]);
    write(
        "dooc.yaml",
        "json_subformats: [{ext: ts, format: json, schema: record.schema.json}]\ndocument: {format: typescript}\n",
    );
    write("record.schema.json", '{"type":"object","properties":{"title":{"type":"string"}}}');
    write("src/example.ts", '{"title":"Sample"}');
    const tool = () =>
        resourcesMain({ ...siteFrom(compileSite(root)), root }, "_format/typescript")?.main;
    expect(tool()).toContain('data-subformat-page="ts"');
    write("literal.typescript", "literal extension");
    expect(readFormatCollection(root, "typescript").records.map((record) => record.file)).toEqual([
        "literal.typescript",
    ]);
    expect(tool()).toContain('data-subformat-embed="format/typescript"');
});

it("exports selected assets and renders trait pages and parameterized tool routes", async () => {
    const { root, write } = fixture();
    const entries = exportEntries(root).map((entry) => entry.name);
    expect(entries).toEqual(expect.arrayContaining(["assets/a.svg", "assets/nested/b.svg"]));
    expect(entries).not.toContain("assets-other/c.svg");
    const site = { ...siteFrom(compileSite(root)), root };
    expect(resourcesMain(site, "_format/media?view=list&folder=assets")?.main).toContain(
        "data-format-collection",
    );
    expect(pageDataResponse(site, "/_format/images?columns=2&rows=1").status).toBe(200);
    expect(pageDataResponse(site, "/_format/images?rows=0").status).toBe(400);
    const html = (await buildBundle(root, { format: "html" })).data;
    expect(html).toContain("data-format-collection");
    write("dooc.yaml", "document: {title: Images, format: media/images}\n");
    expect(compileSite(root).errors).toEqual([]);
    expect(exportEntries(root).map((entry) => entry.name)).toContain("assets-other/c.svg");
    expect((await buildBundle(root, { format: "html" })).data).toContain("data-format-collection");
});
