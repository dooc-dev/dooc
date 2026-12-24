import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FigureEntry } from "../core/content-types.js";
import { parseSvg } from "../core/figure-markup.js";
import { blocksHtml, emptyCtx } from "../core/html.js";
import { dependencyUrls } from "../core/markdown-resources.js";
import { collectRefs, parseDoc } from "./dialect.js";
import { rewriteFileLinks } from "./files.js";
import { formatMarkdown } from "./format.js";
import { toBlocks } from "./from-mdast.js";

const page = (source: string) => {
    const { root, errors } = parseDoc(source);
    return { errors, ...toBlocks(root, source) };
};
const svg: FigureEntry = {
    name: "logo",
    file: "img/logo.svg",
    ...parseSvg(
        "img/logo.svg",
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script>alert(1)</script></svg>',
        [],
    ),
};
const render = (source: string) =>
    blocksHtml(page(source).blocks, { ...emptyCtx, figures: new Map([["logo", svg]]) });

describe("HTML in Markdown", () => {
    it("aligns Markdown between tags and keeps headings in the outline", () => {
        const source = '<div align="center">\n\n# Title\n\nSome **bold** text\n\n</div>\n\nAfter\n';
        const { errors, blocks, toc, lines } = page(source);
        expect(errors).toEqual([]);
        expect(toc.map((entry) => entry.slug)).toEqual(["title"]);
        expect(blocks.map((block) => block.type)).toEqual(["container", "p"]);
        expect(lines).toEqual([1, 9]);
        expect(render(source)).toContain(
            '<div class="md-block" data-align="center"><h1 id="title">',
        );
        expect(page('<h2 align="center">Setup</h2>\n').toc[0]?.slug).toBe("setup");
    });

    it("folds content, including code and semantic blocks", () => {
        const source =
            "<details>\n<summary><b>More</b></summary>\n\n```sh\nls\n```\n\n```graphth\n[a]: A\n```\n\n</details>\n";
        expect(page(source).errors).toEqual([]);
        const html = render(source);
        expect(html).toContain(
            '<details class="md-details"><summary><strong>More</strong></summary>',
        );
        expect(html).toContain("ls");
        expect(html).toContain("<svg");
        expect(html.endsWith("</details>")).toBe(true);
    });

    it("links badges and shows local images without running their scripts", () => {
        const source =
            '<a href="https://example.com/"><img src="https://example.com/a.svg?x=1&amp;y=2" alt="A &quot;b&quot;"></a> <img src="img/logo.svg" alt="Logo" width="20">\n';
        expect(page(source).errors).toEqual([]);
        const html = render(source);
        expect(html).toContain('<a href="https://example.com/"><img');
        expect(html).toContain('src="https://example.com/a.svg?x=1&amp;y=2"');
        expect(html).toContain('alt="A &quot;b&quot;"');
        expect(html).toContain('src="data:image/svg+xml,');
        expect(html).toContain('width="20"');
        // An SVG image is parsed as XML, which rejects attributes without a value.
        const image = decodeURIComponent(/svg\+xml,([^"]+)/.exec(html)?.[1] ?? "");
        expect(image).toContain("data-doc-figure-theme");
        expect(image).not.toMatch(/<[^>]*\s[\w-]+(?=[\s>])(?!=)[^>=]*>/);
        expect(html).not.toContain("<script");
    });

    it("selects picture sources with the page theme", () => {
        const html = render(
            '<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="img/logo.svg">\n  <img src="img/logo.svg" alt="Logo">\n</picture>\n',
        );
        expect(html).toContain("data-theme-variants");
        expect(html).toContain('data-theme-variant="dark" hidden');
    });

    it.each([
        ["<script>alert(1)</script>", "outside the dialect"],
        ['<img src="a.svg" onerror="alert(1)">', '"onerror" is not allowed'],
        ['<div style="color:red">\n\nx\n\n</div>', '"style" is not allowed'],
        ['<a href="javascript:alert(1)">x</a>', "links require"],
        ['<img src="http://example.com/a.png">', "HTTPS"],
        ['<img src="../a.png">', "docs root"],
        ['<img src="data:image/svg+xml,x">', "L1"],
        ['<div align="center">\n\nx', "<div> is not closed"],
        ["x</sub>", "no matching opening tag"],
        ["text <div>x</div>", "must start its own block"],
        ["<details>\n\nx\n\n</details>", "must start with one <summary>"],
        ["<img src=a.png>", "quoted value"],
        ["<!-- open", "not closed"],
    ])("rejects %s", (source, message) => {
        expect(page(`${source}\n`).errors.join("\n")).toContain(message);
    });

    it("never renders rejected markup as HTML", () => {
        for (const source of [
            'x <img src="a.svg" onerror="alert(1)"> y',
            "x <script>alert(1)</script> y",
            '<a href="javascript:alert(1)">x</a>',
        ]) {
            const html = render(source);
            expect(html).not.toMatch(/<img|<script|href="javascript/);
        }
    });

    it("collects, moves and formats references without changing the markup", () => {
        const source =
            '<div align="center">\n\n<a href="docs/a.md#top"><img src="img/logo.svg" alt="Logo"></a>\n\n</div>\n';
        expect(dependencyUrls(source)).toEqual({
            images: ["img/logo.svg"],
            embeds: ["img/logo.svg"],
            links: ["docs/a.md#top"],
        });
        expect(collectRefs(parseDoc(source).root).figures).toEqual(["img/logo.svg"]);
        const moves = new Map([
            ["img/logo.svg", "assets/logo.svg"],
            ["docs/a.md", "guide/a.md"],
        ]);
        expect(rewriteFileLinks(source, moves)).toBe(
            source.replace("img/logo", "assets/logo").replace("docs/a", "guide/a"),
        );
        expect(formatMarkdown(source)).toBe(source);
    });

    it("accepts the repository README", () => {
        const source = readFileSync(new URL("../../../../README.md", import.meta.url), "utf8");
        expect(parseDoc(source).errors).toEqual([]);
    });
});
