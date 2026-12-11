import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createCompiler } from "../../engine/src/compiler/compile.js";
import { exportEntries } from "../../engine/src/compiler/export.js";
import { projectRoot } from "../../engine/src/compiler/manifest.js";
import { fileDocumentId } from "../../engine/src/core/files.js";
import { libraryReference } from "../../engine/src/core/library-reference.js";
import {
    publishHtml,
    renderDocFile,
    renderEntryHtml,
    resourcesMain,
    type Site,
    siteFrom,
    textfilePreviewHtml,
} from "./serve.js";

let root: string;
const embed = "![Page links](book.dooc.yaml?library=link-graph)";
function pageByTitle(site: Site, title: string) {
    const page = site.entries.find((entry) => entry.frontmatter?.title === title);
    if (!page) throw new Error(`Missing fixture page: ${title}`);
    return page;
}
beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dooc-link-graph-"));
    mkdirSync(join(root, "sub"));
    writeFileSync(
        join(root, "book.dooc.yaml"),
        `system:
  library: [link-graph]
document:
  url: home.md
  title: Home
  children:
    - document: {url: sub/dooc.yaml, title: Guide}
    - document: {url: alone.md, title: Alone}
    - document: {library: link-graph, title: Page map}
`,
    );
    projectRoot(join(root, "book.dooc.yaml"));
    writeFileSync(
        join(root, "sub/dooc.yaml"),
        `document:
  url: intro.md
  children:
    - document: {url: "next step.md", title: Next}
    - document: {url: "dooc.yaml?library=link-graph", title: Section map}
`,
    );
    writeFileSync(
        join(root, "home.md"),
        [
            "[Guide](sub/intro.md) and [Heading](./sub/intro.md#intro)",
            "[This page](home.md) and [Web](https://example.com/alone.md)",
            "`[Example](alone.md)`",
            "~~~md\n[Example](alone.md)\n~~~",
            embed,
        ].join("\n\n"),
    );
    writeFileSync(
        join(root, "sub/intro.md"),
        "## Intro\n\n~~~callouth\n[Next](next%20step.md)\n~~~\n",
    );
    writeFileSync(join(root, "sub/next step.md"), "[Back](intro.md)");
    writeFileSync(join(root, "alone.md"), "");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("draws authored links in the Library, sidebar page, Markdown embed and offline HTML", () => {
    const compiled = createCompiler(root).compile();
    expect(compiled.errors).toEqual([]);
    const site = { ...siteFrom(compiled), root };
    const library = resourcesMain(site, "_library")?.main ?? "";
    expect(library).toContain('href="/_library/link-graph" aria-current="page"');
    expect(library).not.toContain('href="/_library/urls"');
    expect(library).toContain("![](book.dooc.yaml?library=link-graph)");
    for (const html of [
        library,
        renderEntryHtml(site, pageByTitle(site, "Page map")).html,
        renderEntryHtml(site, pageByTitle(site, "Home")).html,
    ]) {
        expect(html).toContain("4 nodes, 3 edges");
        expect(html).not.toContain("Fit to width");
        expect(html.match(/<circle r="7"/g)).toHaveLength(4);
        expect(html).toContain("<title>Home → Guide</title>");
        expect(html).toContain("<title>Guide → Next</title>");
        expect(html).toContain("<title>Next → Guide</title>");
        expect(html).toContain('href="/sub/next%20step" title="sub/next step.md">Next</a>');
    }
    expect(renderEntryHtml(site, pageByTitle(site, "Section map")).html).toContain(
        "2 nodes, 2 edges",
    );
    const html = publishHtml(site, "");
    expect(html).toContain('href="#/sub/next%20step" title="sub/next step.md">Next</a>');
    expect(exportEntries(root).map((entry) => entry.name)).toContain("sub/next step.md");
});

it("keeps one missing node per path and resolves it again when the file returns", () => {
    const path = "sub/next step.md";
    writeFileSync(
        join(root, "alone.md"),
        "[First](sub/next%20step.md#one) and [Second](sub/next%20step.md#two)",
    );
    rmSync(join(root, path));
    const compiler = createCompiler(root);
    const graph = () => {
        const site = { ...siteFrom(compiler.compile()), root };
        return renderEntryHtml(site, pageByTitle(site, "Page map")).html;
    };
    const missing = graph();
    expect(missing.match(/data-file="sub\/next step\.md" data-missing/g)).toHaveLength(1);
    expect(missing).toContain("<title>Alone → next step.md</title>");
    expect(missing).toContain("<title>Guide → next step.md</title>");
    expect(missing).not.toContain('href="/sub/next%20step"');
    writeFileSync(join(root, path), "# Restored page");
    expect(graph()).toContain('href="/sub/next%20step"');
    expect(graph()).not.toContain("data-missing");
    writeFileSync(join(root, "alone.md"), "[Retained](other.md)");
    writeFileSync(join(root, "other.md"), "Available outside the sidebar.");
    expect(graph()).toContain('href="/_files/file/other.md"');
    rmSync(join(root, "other.md"));
    expect(graph()).toContain('data-file="other.md" data-missing');
});

it("includes incoming links in a selective preview and substitutes unsaved links in a draft", () => {
    const focused = "![Guide links](sub/intro.md?library=link-graph)";
    writeFileSync(join(root, "alone.md"), focused);
    const compiler = createCompiler(root);
    const id = fileDocumentId("alone.md");
    const read = () => ({ ...siteFrom(compiler.compile(new Set([id]))), root });
    const site = read();
    const entry = pageByTitle(site, "Alone");
    const preview = renderEntryHtml(site, entry).html;
    expect(preview).toContain("3 nodes, 3 edges");
    expect(preview).not.toContain('title="alone.md"');
    const draft = renderDocFile(site, entry.file, `${focused}\n\n[Guide](sub/intro.md)`);
    expect(draft.errors).toEqual([]);
    expect(draft.html).toContain("<title>Alone → Guide</title>");
    writeFileSync(join(root, "home.md"), "No outgoing links.");
    const updated = read();
    expect(renderEntryHtml(updated, pageByTitle(updated, "Alone")).html).toContain(
        "2 nodes, 2 edges",
    );
});

it("reports invalid sources and shows an empty state for a document with no Markdown pages", () => {
    for (const url of [
        "../file.md?library=link-graph",
        "x.md?library=link-graph#one",
        "x.md?library=link-graph&recursive=false",
    ])
        expect(() => libraryReference(url)).toThrow();
    writeFileSync(join(root, "home.md"), "![](missing.md?library=link-graph)");
    expect(createCompiler(root).compile().errors.join()).toContain(
        "Link graph source is not in this document: missing.md",
    );
    expect(() => exportEntries(root)).toThrow("Link graph source");
    writeFileSync(join(root, "book.dooc.yaml"), "document: {library: link-graph, title: Map}");
    const site = { ...siteFrom(createCompiler(root).compile()), root };
    expect(renderEntryHtml(site, pageByTitle(site, "Map")).html).toContain("No Markdown pages");
});

it("follows links in the selected translation when only the graph page is compiled", () => {
    mkdirSync(join(root, "locales/jpn"), { recursive: true });
    writeFileSync(join(root, "locales/jpn/home.md"), "[Alone](alone.md)");
    writeFileSync(join(root, "alone.md"), embed);
    const compiled = createCompiler(root, { locale: "jpn" }).compile(
        new Set([fileDocumentId("alone.md")]),
    );
    expect(compiled.errors).toEqual([]);
    const site = { ...siteFrom(compiled), root };
    const html = renderEntryHtml(site, pageByTitle(site, "Alone")).html;
    expect(html).toContain("<title>Home → Alone</title>");
    expect(html).not.toContain("<title>Home → Guide</title>");
});

it("builds a graph for a Markdown file preview opened from a metadata-only site", () => {
    writeFileSync(join(root, "alone.md"), "![](card.md)");
    writeFileSync(join(root, "card.md"), embed);
    const compiled = createCompiler(root).compile(new Set([fileDocumentId("alone.md")]));
    const site = { ...siteFrom(compiled), root };
    expect(textfilePreviewHtml(site, "card.md", embed)).toContain("<title>Home → Guide</title>");
});
