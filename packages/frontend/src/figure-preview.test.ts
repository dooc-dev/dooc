import { expect, it } from "vitest";
import type { FigureEntry } from "../../engine/src/core/content-types.js";
import { blocksHtml } from "../../engine/src/core/html.js";
import { deferredFigureHtml } from "./figure-preview.js";

it("reserves the natural image width and ratio without evaluating the lazy markup", () => {
    const image: FigureEntry = {
        name: "shot",
        file: "shot.png",
        kind: "image",
        dimensions: { width: 1600, height: 880 },
        deferred: true,
        get markup(): string {
            throw new Error("Unexpected image read");
        },
    };
    expect(deferredFigureHtml(image)).toContain('style="width:1600px;aspect-ratio:1600 / 880"');
    image.dimensions = undefined;
    expect(deferredFigureHtml(image)).not.toContain("data-figure-size");
});

it("uses the same display width and viewBox ratio as the loaded SVG frame", () => {
    const svg = {
        name: "drawing",
        file: "drawing.svg",
        kind: "svg" as const,
        markup: `<svg width="300" viewBox="0 0 600 200">${" ".repeat(100_001)}</svg>`,
    };
    expect(deferredFigureHtml(svg)).toContain('style="width:300px;aspect-ratio:600 / 200"');
});

it("defers large local figures without embedding bytes, preserving offline exports and labels", () => {
    const figure = {
        name: "large",
        file: 'assets/large "file".pdf',
        kind: "pdf" as const,
        markup: `<object>${"X".repeat(100_001)}</object>`,
    };
    const ctx = { figures: new Map([[figure.name, figure]]), terms: [] };
    const blocks = [{ type: "figureRef" as const, name: figure.name, alt: '<Demo> "PDF"' }];
    const local = blocksHtml(blocks, { ...ctx, figurePreview: deferredFigureHtml });
    expect(local).toContain(
        'data-figure-preview="/api/figure-preview?file=assets%2Flarge%20%22file%22.pdf&amp;label=%3CDemo%3E%20%22PDF%22"',
    );
    expect(local).toContain("&lt;Demo&gt; &quot;PDF&quot;");
    expect(local).toContain('role="status"');
    expect(local).toContain("height:640px;max-height:80vh;min-height:320px");
    expect(local).not.toContain("Retry");
    expect(local).not.toContain("Load preview");
    expect(local).not.toContain(figure.markup);
    expect(local).toContain("data-resource-interactive");
    expect(deferredFigureHtml(figure, "fig-frame", blocks[0]?.alt).length).toBeLessThan(600);
    expect(blocksHtml(blocks, ctx)).toContain(figure.markup);
    expect(deferredFigureHtml({ ...figure, markup: "small" })).toBe("small");
    expect(deferredFigureHtml(figure, "fig-frame figpop-frame")).not.toContain("button");
});
