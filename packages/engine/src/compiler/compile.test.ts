import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blocksHtml } from "../core/html.js";
import { docDisplayName } from "../core/taxonomy.js";
import { compileDraft, compileSite, createCompiler } from "./compile.js";
import { exportEntries } from "./export.js";
import { translationLanguages } from "./locales.js";
import { writeTextfile } from "./textfile.js";

const writeDoc = (path: string, _title: string): void => {
    writeFileSync(path, "Body.\n");
};

// content/ = flat <id>.md files; dooc.yaml sits at the docs root.
const makeRoot = (manifest: string, docs: Record<string, string> = {}): string => {
    const root = mkdtempSync(join(tmpdir(), "docs-build-"));
    const content = join(root, "content");
    mkdirSync(content, { recursive: true });
    writeFileSync(join(root, "dooc.yaml"), manifest);
    for (const [id, title] of Object.entries(docs)) {
        writeDoc(join(content, `${id}.md`), title);
    }
    return root;
};

describe("compileSite manifest", () => {
    it("orders the dooc.yaml tree in pre-order and sets parent (unlimited depth)", () => {
        const root = makeRoot("- b:\n    - c:\n        - d\n- a\n", {
            a: "A",
            b: "B",
            c: "C",
            d: "D",
        });
        const { docs, errors } = compileSite(root);
        expect(errors).toEqual([]);
        expect(docs.map((d) => [d.id, d.parent, d.file])).toEqual([
            ["b", undefined, "content/b.md"],
            ["c", "b", "content/c.md"],
            ["d", "c", "content/d.md"],
            ["a", undefined, "content/a.md"],
        ]);
    });

    it("errors on md files missing from the manifest / ids without an md / files outside the convention", () => {
        const root = makeRoot("- a\n- ghost\n", { a: "A", orphan: "O" });
        mkdirSync(join(root, "content", "old-folder"));
        const { errors } = compileSite(root);
        expect(errors).toContain("content/orphan.md: not registered in dooc.yaml");
        expect(errors).toContain("content/ghost.md: listed in dooc.yaml but the file is missing");
        expect(errors.some((e) => e.startsWith("content/old-folder: "))).toBe(true);
    });

    it("errors on a missing / broken dooc.yaml / duplicate ids", () => {
        const none = makeRoot("", { a: "A" });
        rmSync(join(none, "dooc.yaml"));
        expect(compileSite(none).errors).toContain("dooc.yaml is required");
        const broken = makeRoot("- a:\n  - [", { a: "A" });
        expect(compileSite(broken).errors.some((e) => e.includes("invalid YAML"))).toBe(true);
        const dup = makeRoot("- a\n- b:\n    - a\n", { a: "A", b: "B" });
        expect(compileSite(dup).errors.some((e) => e.includes('duplicate id "a"'))).toBe(true);
    });
});

describe("term code blocks", () => {
    it("collects inline definitions with document-based identities", () => {
        const root = makeRoot("- a\n- b\n");
        const dir = join(root, "content");
        const declaration = (term: string) =>
            `~~~termth\nname: ${term}\ndefinition: Definition\n~~~\n`;
        writeFileSync(join(dir, "a.md"), declaration("alpha"));
        writeFileSync(join(dir, "b.md"), declaration("beta"));
        const built = compileSite(root);
        expect(built.errors).toEqual([]);
        expect(built.terms.map((e) => e.id)).toEqual(["content/a.md#L1", "content/b.md#L1"]);
        expect(built.docs[0]?.blocks).toEqual([
            {
                type: "term",
                entry: { id: "content/a.md#L1", name: "alpha", definition: "Definition" },
                inlineFile: {
                    name: "inline.termth",
                    source: "name: alpha\ndefinition: Definition",
                },
            },
        ]);
        writeFileSync(join(dir, "b.md"), declaration("alpha"));
        const conflict = compileSite(root);
        expect(conflict.errors).toEqual([]);
    });
});

describe("createCompiler (incremental compile for the reader)", () => {
    const fixture = (): { root: string; all: string } => {
        const root = makeRoot("- a\n- b\n", { a: "A", b: "B" });
        return { root, all: join(root, "content") };
    };

    it("routes Markdown media embeds, preserves binary exports and applies changed registrations to cached docs and drafts", () => {
        const { root, all } = fixture();
        mkdirSync(join(root, "figures"));
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Shape</title></svg>';
        const png = Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT6sAAAAASUVORK5CYII=",
            "base64",
        );
        writeFileSync(join(root, "figures/shape.svg"), svg);
        writeFileSync(join(root, "figures/pixel.png"), png);
        writeFileSync(
            join(root, "figures/card.html"),
            "<!--fig\ntitle: Card\n-->\n<p>HTML content</p>",
        );
        const body =
            "![Shape label](figures/shape.svg)\n![Pixel & label](figures/pixel.png)\n![](figures/card.html)\n\n![](figures/shape.svg#L1)\n";
        writeFileSync(join(all, "a.md"), body);
        const compiler = createCompiler(root);
        const first = compiler.compile();
        expect(first.errors).toEqual([]);
        const doc = first.docs[0];
        if (!doc) throw new Error("Missing document");
        expect(doc.blocks).toEqual([
            { type: "figureRef", name: "shape", alt: "Shape label" },
            { type: "figureRef", name: "pixel", alt: "Pixel & label" },
            { type: "figureRef", name: "card", alt: "" },
            {
                type: "code",
                filename: "figures/shape.svg",
                range: "#L1",
                lang: "svg",
                lines: [svg],
            },
        ]);
        expect(first.sources.get("content/a.md")?.lines).toEqual([1, 2, 3, 5]);
        expect(doc.refs.figures).toEqual(["shape", "pixel", "card"]);
        const figures = new Map(first.figures.map((figure) => [figure.name, figure]));
        const html = blocksHtml(doc.blocks, { figures, terms: [] });
        expect(html).toContain('title="Shape label"');
        expect(html).toContain('alt="Pixel &amp; label"');
        expect(html).not.toContain("<figcaption");
        expect(html).toContain('data-doc-figure-frame="html" sandbox="allow-scripts"');
        expect(html).not.toContain("allow-same-origin");
        expect(
            exportEntries(root).find((entry) => entry.name === "figures/pixel.png")?.data,
        ).toEqual(png);

        const second = compiler.compile();
        const draft = compileDraft({ root, docs: second.docs, figures }, "content/a.md", body);
        expect(draft.source.errors).toEqual([]);
        expect(draft.doc.blocks).toEqual(second.docs[0]?.blocks);
    });

    it("does not re-parse docs when the disk is unchanged (same blocks reference) and rebuilds them when it changes", () => {
        const { root, all } = fixture();
        const compiler = createCompiler(root);
        const first = compiler.compile().docs;
        const second = compiler.compile().docs;
        expect(second[0]?.blocks).toBe(first[0]?.blocks);
        writeFileSync(join(all, "a.md"), "Updated body\n");
        const third = compiler.compile().docs;
        expect(third[0]?.blocks).not.toBe(first[0]?.blocks);
        expect(third[1]?.blocks).toBe(first[1]?.blocks);
    });

    it("reuses only active pages across outline edits and checks links against the new revision", () => {
        const { root, all } = fixture();
        const manifest = join(root, "dooc.yaml");
        const compiler = createCompiler(root);
        const read = () => {
            const result = compiler.compile();
            expect(result).toEqual(compileSite(root));
            return result;
        };
        try {
            writeFileSync(join(all, "a.md"), "# One\n");
            writeFileSync(join(all, "b.md"), "[See](content/a.md#one)\n");
            const [a, b] = read().docs;
            writeFileSync(manifest, "- b:\n    - a\n");
            const moved = read();
            expect(moved.docs[0]?.blocks).toBe(b?.blocks);
            expect(moved.docs[1]?.blocks).toBe(a?.blocks);
            expect(moved.docs[1]?.parent).toBe("b");
            expect(moved.errors).toEqual([]);
            const draft = { id: "a", raw: "# Two\n" };
            expect(compiler.compile(undefined, draft)).toEqual(
                createCompiler(root).compile(undefined, draft),
            );
            expect(read().docs[1]?.blocks).toBe(a?.blocks);
            writeFileSync(join(all, "a.md"), draft.raw);
            const edited = read();
            expect(edited.docs[0]?.blocks).toBe(b?.blocks);
            expect(edited.errors.join()).toContain("missing heading");
            writeFileSync(manifest, "- a\n");
            rmSync(join(all, "b.md"));
            expect(read().docs[0]?.blocks).toBe(edited.docs[1]?.blocks);
            writeFileSync(join(all, "b.md"), "[See](content/a.md#one)\n");
            writeFileSync(manifest, "- b\n- a\n");
            expect(read().docs[0]?.blocks).not.toBe(b?.blocks);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("keeps docs with front-matter available for editing (title = file name) and returns errors per doc", () => {
        const { root, all } = fixture();
        writeFileSync(join(all, "a.md"), "---\ntags: [x]\n---\n\nBody\n");
        const compiled = compileSite(root);
        expect(docDisplayName(compiled.docs[0], "")).toBe("a");
        expect(compiled.sources.get("content/a.md")?.frontmatter).toEqual({ title: "a" });
        expect(compiled.sources.get("content/a.md")?.errors.length).toBeGreaterThan(0);
        expect(compiled.errors.some((e) => e.startsWith("content/a.md: "))).toBe(true);
    });

    it("resolves each doc's lang to the site default (defaultLang option)", () => {
        const { root, all } = fixture();
        writeFileSync(join(all, "a.md"), "Body\n");
        const langs = (defaultLang?: string): string[] =>
            compileSite(root, defaultLang ? { defaultLang } : {}).docs.map((d) => d.lang);
        expect(langs()).toEqual(["en", "en"]);
        expect(langs("de")).toEqual(["de", "de"]);
    });

    it("reads manifest defaultLang on every compile, including source-language translation selection", () => {
        const { root, all } = fixture();
        writeFileSync(join(all, "a.md"), "Body\n");
        writeFileSync(join(root, "dooc.yaml"), "defaultLang: jpn\ndocs: [a, b]\n");
        writeTextfile(root, "locales/eng/content/b.md", "English body\n", null);
        const compiler = createCompiler(root);
        const english = createCompiler(root, { locale: "eng" });
        expect(compiler.compile().defaultLang).toBe("jpn");
        expect(compiler.compile().docs.map((doc) => doc.lang)).toEqual(["jpn", "jpn"]);
        expect(english.compile().docs[1]?.body).toBe("English body\n");
        writeFileSync(join(root, "dooc.yaml"), "defaultLang: eng\ndocs: [a, b]\n");
        expect(compiler.compile().defaultLang).toBe("eng");
        expect(compiler.compile().docs.map((doc) => doc.lang)).toEqual(["eng", "eng"]);
        expect(english.compile().docs[1]?.title).toBe("b");
        writeFileSync(join(root, "dooc.yaml"), "defaultLang: invalid language\ndocs: [a, b]\n");
        expect(compiler.compile().errors.join()).toContain("dooc.yaml: defaultLang");
    });

    it("compileDraft: validates unsaved source in the site context (file links / figures)", () => {
        const { root } = fixture();
        const compiled = compileSite(root);
        const { doc, source } = compileDraft(
            {
                docs: compiled.docs,
                figures: new Map([["x", { file: "figures/x.svg" }]]),
            },
            "content/a.md",
            "[ok](content/b.md) [ng](content/zzz.md)\n\n![](figures/nope.svg)\n\n![](figures/x.png)\n\n![ok](figures/x.svg)\n",
        );
        expect(doc.id).toBe("a");
        expect(doc.refs).toEqual({
            figures: ["nope", "x", "x"],
            terms: [],
            documents: ["content/b.md", "content/zzz.md"],
        });
        // Same name but a different extension (x.png ≠ x.svg) is unresolved
        expect(source.errors).toEqual([
            '"nope.svg" is not in figures/',
            '"x.png" is not in figures/',
            'Document link "content/zzz.md" is unresolved (check the file path)',
        ]);
    });

    it("validates the programmatic default language", () => {
        const { root } = fixture();
        const invalid = compileSite(root, { defaultLang: "invalid language tag" });
        expect(invalid.siteErrors).toContain("defaultLang must be a BCP 47 language tag");
        expect(invalid.errors).toEqual(expect.arrayContaining(invalid.siteErrors));
    });
});

describe("repository handbook", () => {
    const root = new URL("../../../../", import.meta.url).pathname;
    it.each([
        undefined,
        ...translationLanguages(root),
    ])("compiles source and translations without validation errors: %s", (locale) =>
        expect(compileSite(root, { locale }).errors).toEqual([]));
});

describe("HTML embeds", () => {
    it.each(["jpn", "eng", "zho"])("keeps external embeds in %s articles", (locale) => {
        const root = makeRoot("- media\n");
        try {
            const tags = ["iframe", "video", "audio"];
            const body = tags.map((tag) => `![](figures/${tag}.html)`).join("\n\n");
            writeFileSync(join(root, "content/media.md"), `${body}\n`);
            mkdirSync(join(root, "figures"));
            for (const tag of tags) {
                writeFileSync(
                    join(root, `figures/${tag}.html`),
                    `<!--fig\ntitle: Fig.${tag}\n-->\n<${tag} src="https://example.com/${tag}"></${tag}>`,
                );
            }
            if (locale !== "jpn")
                writeTextfile(root, `locales/${locale}/content/media.md`, `${body}`, null);
            const result = compileSite(root, { defaultLang: "jpn", locale });
            expect(result.errors).toEqual([]);
            const media = result.docs.find((doc) => doc.id === "media");
            expect(media?.lang).toBe(locale);
            for (const tag of tags) {
                expect(media?.refs.figures).toContain(tag);
                const figure = result.figures.find((fig) => fig.name === tag);
                expect(figure?.kind).toBe("html");
                expect(figure?.markup).toContain(`<${tag}`);
                expect(figure?.markup).toContain(`src="https://example.com/${tag}"`);
            }
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});
