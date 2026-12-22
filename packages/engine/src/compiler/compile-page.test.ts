import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { flattenTree } from "../core/content-metadata.js";
import { compileDraft, createCompiler } from "./compile.js";
import * as dialect from "./dialect.js";
import { readFileSync, readSync } from "./host.js";
import { readManifest } from "./manifest.js";

vi.mock("./host.js", async (original) => {
    const host = await original<typeof import("./host.js")>();
    return { ...host, readFileSync: vi.fn(host.readFileSync), readSync: vi.fn(host.readSync) };
});
const roots: string[] = [];
afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const fixture = () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-compile-page-"));
    roots.push(root);
    writeFileSync(
        join(root, "dooc.yaml"),
        "document:\n  title: Guide\n  url: home.md\n  children:\n    - document: { title: Other, url: other.md }\n",
    );
    writeFileSync(
        join(root, "home.md"),
        "# Home\n\n![Selected](selected.svg)\n\n[Other](other.md)\n",
    );
    writeFileSync(join(root, "other.md"), "# Other heading\n\n![Unrelated](unrelated.svg)\n");
    writeFileSync(
        join(root, "selected.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    );
    writeFileSync(join(root, "unrelated.svg"), "Invalid SVG");
    const pages = flattenTree(readManifest(root).tree);
    const [home, other] = pages;
    if (!home || !other) throw new Error("Expected two fixture pages");
    return { root, pages, home, other, compiler: createCompiler(root) };
};

it("shares record and schema reads across embeds and refreshes them on the next compile", () => {
    const { root, compiler } = fixture();
    const write = (name: string, source: string) => writeFileSync(join(root, name), source);
    write(
        "dooc.yaml",
        "docs: [home, {subformat: issue, title: Issues}]\nsubformats: [{ext: issue, format: json, schema: issue.schema.json}]\n",
    );
    mkdirSync(join(root, "content"));
    write("content/home.md", "![All](issue.schema.json)\n\n![One](one.issue)\n");
    write(
        "issue.schema.json",
        JSON.stringify({
            type: "object",
            properties: {
                name: { $ref: "name.json" },
                parent: { type: "string", pattern: "\\.issue$" },
            },
        }),
    );
    write("name.json", '{"type":"string"}');
    write("one.issue", '{"name":"First"}');
    vi.mocked(readFileSync).mockClear();
    const collection = () => compiler.compile().docs.find((doc) => doc.subformat)?.subformat;
    const first = collection();
    expect(first?.records.map((record) => record.file)).toEqual(["one.issue"]);
    expect(first?.fields.find((field) => field.name === "parent")?.options).toEqual(["one.issue"]);
    for (const file of ["issue.schema.json", "name.json", "one.issue"]) {
        expect(
            vi.mocked(readFileSync).mock.calls.filter(([path]) => path === join(root, file)),
        ).toHaveLength(1);
    }
    write("name.json", '{"type":"integer"}');
    write("two.issue", '{"name":2}');
    const second = collection();
    expect(second?.records.map((record) => record.file)).toEqual(["two.issue"]);
    expect(second?.fields.find((field) => field.name === "parent")?.options).toEqual([
        "one.issue",
        "two.issue",
    ]);
});

it("reads selected content and assets while retaining the complete navigation tree", () => {
    const { root, pages, home, other, compiler } = fixture();
    const selected = new Set([home.id]);
    const parsePage = vi.spyOn(dialect, "parsePage");
    const parseDoc = vi.spyOn(dialect, "parseDoc");
    vi.mocked(readFileSync).mockClear();
    const result = compiler.compile(selected);
    expect(parsePage.mock.calls.map(([, , file]) => file)).toEqual(["home.md"]);
    expect(parseDoc).not.toHaveBeenCalled();
    expect(result.sources.get("other.md")).toMatchObject({
        raw: "",
        frontmatter: { title: "Other" },
        lines: [],
    });
    const reads = vi.mocked(readFileSync).mock.calls.map(([path]) => String(path));
    expect(reads).toContain(join(root, "home.md"));
    expect(reads).toContain(join(root, "selected.svg"));
    expect(reads).not.toContain(join(root, "other.md"));
    expect(reads).not.toContain(join(root, "unrelated.svg"));
    expect(result.docs.map(({ id }) => id)).toEqual(pages.map(({ id }) => id));
    expect(result.figures.map(({ file }) => file)).toEqual(["selected.svg"]);
    expect(result.errors).toEqual([]);

    const next = compiler.compile(new Set([other.id]));
    expect(next.sources.get("other.md")?.raw).toContain("Other heading");
    expect(next.figures.map(({ file }) => file)).toEqual(["unrelated.svg"]);
    const full = compiler.compile();
    expect(full.sources.get("home.md")?.raw).toContain("# Home");
    expect(full.sources.get("other.md")?.raw).toContain("Other heading");
    expect(full.figures).toHaveLength(2);
    expect(full.errors.some((error) => error.includes("unrelated.svg"))).toBe(true);
});

it("reads just the PNG header until a live preview needs the image bytes", () => {
    const { root, home } = fixture();
    const path = join(root, "screen.png");
    const bytes = Buffer.alloc(100_000);
    bytes.write("89504e470d0a1a0a0000000d494844520000064000000370", "hex");
    writeFileSync(path, bytes);
    writeFileSync(join(root, "home.md"), "![Screen](screen.png)\n");
    const compiler = createCompiler(root, { inlineFigureLimit: 100_000 });
    const result = compiler.compile(new Set([home.id]));
    const image = result.figures[0];
    expect(image?.dimensions).toEqual({ width: 1600, height: 880 });
    expect(image?.deferred).toBe(true);
    expect(readSync).toHaveBeenCalledWith(expect.any(Number), expect.any(Uint8Array), 0, 24, 0);
    const reads = () => vi.mocked(readFileSync).mock.calls.filter(([file]) => file === path);
    expect(reads()).toHaveLength(0);
    expect(image?.markup).toContain('width="1600" height="880"');
    expect(image?.markup).toContain(bytes.toString("base64"));
    expect(reads()).toHaveLength(1);
});

it("loads linked headings once for validation without loading their unrelated assets", () => {
    const { root, home, compiler } = fixture();
    writeFileSync(
        join(root, "other.md"),
        "# Other heading\n\n[Back](home.md)\n\n![Unrelated](unrelated.svg)\n",
    );
    writeFileSync(
        join(root, "home.md"),
        "[Valid](other.md#other-heading)\n\n[Invalid](other.md#missing)\n",
    );
    vi.mocked(readFileSync).mockClear();
    const result = compiler.compile(new Set([home.id]));
    expect(result.sources.get("home.md")?.errors).toEqual([
        'Document link "other.md#missing" refers to a missing heading',
    ]);
    expect(result.docs[1]?.refs.documents).toEqual(["home.md"]);
    const reads = vi.mocked(readFileSync).mock.calls.map(([path]) => String(path));
    expect(reads.filter((file) => file === join(root, "other.md"))).toHaveLength(1);
    expect(reads).not.toContain(join(root, "unrelated.svg"));
});

it("validates self-links against the draft's own headings without changing the saved page", () => {
    const { root, compiler } = fixture();
    const { docs } = compiler.compile();
    const raw = "# Renamed\n\n[New](home.md#renamed) and [Old](home.md#home)\n";
    const { source } = compileDraft({ root, docs, figures: new Map() }, "home.md", raw);
    expect(source.errors).toEqual(['Document link "home.md#home" refers to a missing heading']);
    expect(docs[0]?.toc.map((entry) => entry.slug)).toEqual(["home"]);
});

it("shares unlisted headings across pages within one compile and checks fresh contents on the next", () => {
    const { root, compiler } = fixture();
    const path = join(root, "notes.md");
    const reads = () => vi.mocked(readFileSync).mock.calls.filter(([file]) => file === path);
    writeFileSync(path, "# First\n");
    writeFileSync(join(root, "home.md"), "[Notes](notes.md)\n");
    compiler.compile();
    expect(reads()).toHaveLength(0);

    writeFileSync(
        join(root, "home.md"),
        "[Notes](notes.md) [First](notes.md#first) [Last](notes.md#last)\n",
    );
    writeFileSync(join(root, "other.md"), "[First](notes.md#first)\n");
    const first = compiler.compile();
    expect(first.errors).toEqual([
        'home.md: Document link "notes.md#last" refers to a missing heading',
    ]);
    expect(reads()).toHaveLength(1);

    writeFileSync(path, "# Last\n");
    expect(compiler.compile().errors).toEqual([
        'home.md: Document link "notes.md#first" refers to a missing heading',
        'other.md: Document link "notes.md#first" refers to a missing heading',
    ]);
    expect(reads()).toHaveLength(2);
});

it("keeps draft headings of unlisted files separate from other pages' saved links", () => {
    const { root, home, compiler } = fixture();
    writeFileSync(join(root, "notes.md"), "# Saved\n");
    writeFileSync(join(root, "other.md"), "[Saved](notes.md#saved)\n");
    const result = compiler.compile(undefined, {
        id: home.id,
        raw: "[New](notes.md#new) and [Saved](notes.md#saved)\n",
        textfiles: new Map([["notes.md", "# New\n"]]),
    });
    expect(result.errors).toEqual([
        'home.md: Document link "notes.md#saved" refers to a missing heading',
    ]);
});

it("checks embedded page headings against the draft without replacing the current page or saved headings", () => {
    const { root, home, compiler } = fixture();
    const raw =
        "# Current\n\n![](other.md)\n\n[Self](home.md#current) [New](other.md#new) [Second](other.md#new-1) [Old](other.md#other-heading)\n";
    const textfiles = new Map([
        ["home.md", "# Ignored\n"],
        ["other.md", "# New\n\n# New\n"],
    ]);
    const errors = ['Document link "other.md#other-heading" refers to a missing heading'];
    const preview = compiler.compile(new Set([home.id]), { id: home.id, raw, textfiles });
    expect(preview.sources.get("home.md")?.errors).toEqual(errors);
    expect(
        vi.mocked(readFileSync).mock.calls.some(([file]) => file === join(root, "other.md")),
    ).toBe(false);

    const { docs } = compiler.compile();
    const draft = compileDraft({ root, docs, figures: new Map(), textfiles }, "home.md", raw);
    expect(draft.source.errors).toEqual(errors);
    expect(docs[1]?.toc.map((entry) => entry.slug)).toEqual(["other-heading"]);
});

it("includes external callout links in graphs without reading unrelated embeds", () => {
    const { root, home, other, compiler } = fixture();
    writeFileSync(join(root, "home.md"), "[Other](other.md#details)\n");
    writeFileSync(
        join(root, "other.md"),
        "## Details\n\n![](note.callouth)\n\n![](large.txt)\n\n![](format/callouth)\n",
    );
    writeFileSync(join(root, "note.callouth"), "[Back](home.md) and [again](home.md)\n");
    writeFileSync(join(root, "unrelated.callouth"), "Unrelated callout\n");
    writeFileSync(join(root, "large.txt"), "Unrelated\n");
    const reads = (file: string) =>
        vi.mocked(readFileSync).mock.calls.filter(([path]) => path === join(root, file)).length;
    const selected = compiler.compile(new Set([home.id]));
    expect(reads("note.callouth")).toBe(0);
    expect(selected.docs[1]?.refs.documents).toEqual(["home.md"]);
    expect(selected.docs[1]?.refs.documents).toEqual(["home.md"]);
    expect(reads("note.callouth")).toBe(1);
    expect(reads("other.md")).toBe(1);
    expect(reads("large.txt")).toBe(0);
    expect(reads("unrelated.callouth")).toBe(0);
    expect(compiler.compile().docs[1]?.refs.documents).toEqual(["home.md"]);
    const draft = compiler.compile(new Set([other.id]), {
        id: other.id,
        raw: "![](note.callouth)\n",
        textfiles: new Map([["note.callouth", "[Other](other.md)"]]),
    });
    expect(draft.docs[1]?.refs.documents).toEqual(["other.md"]);
    expect(compiler.compile().docs[1]?.refs.documents).toEqual(["home.md"]);

    mkdirSync(join(root, "themes/dark"), { recursive: true });
    writeFileSync(join(root, "themes/dark/note.callouth"), "[Dark](other.md)\n");
    writeFileSync(join(root, "home.md"), "# Home\n");
    const targets = ["home.md", "other.md"];
    expect(compiler.compile(new Set([home.id])).docs[1]?.refs.documents).toEqual(targets);
    expect(compiler.compile().docs[1]?.refs.documents).toEqual(targets);
});
