import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browserTest, open, root, start, urls } from "./browser-fixture.mjs";
import { testDocumentDownload } from "./document-download.mjs";
import { testEditorLayout } from "./editor-layout.mjs";
import { testTouchLinkPreviews } from "./link-preview-touch.mjs";
import { primaryArticle } from "./reading-surface.mjs";
import { testSplitBuild } from "./split-build.mjs";
import { testViewerStartup } from "./viewer-startup.mjs";

browserTest(
    "Read and edit pages preserve drafts and the mobile editor header resizes to both edges",
    (page) => testEditorLayout(page, root, start, open),
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
);

for (const product of ["editor", "reader"])
    browserTest(
        `Touch link previews preserve taps and scrolling (${product})`,
        async (page) => {
            const project = join(root, `touch-preview-${product}`);
            mkdirSync(project);
            writeFileSync(
                join(project, "dooc.yaml"),
                "document:\n  title: Home\n  url: home.md\n  children:\n    - document: { title: Guide, url: guide.md }\n",
            );
            writeFileSync(
                join(project, "home.md"),
                `# Home\n\n[Read the guide](guide.md)\n\n${"A paragraph for scrolling the document.\n\n".repeat(40)}`,
            );
            writeFileSync(
                join(project, "guide.md"),
                `# Guide\n\n${"A paragraph for scrolling the preview.\n\n".repeat(40)}`,
            );
            await testTouchLinkPreviews(page, await start(product, "node", project));
        },
        { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    );

for (const mode of ["editor", "reader"])
    browserTest(`Playground home opens feature and collection pages (${mode})`, async (page) => {
        await open(page, urls[mode], mode === "editor");
        const article = page.locator(primaryArticle);
        const sections = [
            "README.md",
            "Concept",
            "Usage",
            "Specification",
            "Catalog",
            "UseCases",
            "AGENTS.md",
            "Features",
            "Project delivery",
            "Formats",
            "Library",
        ];
        const topLinks = page.locator("#nav-docs > .nav-item > .nav-row > a");
        assert.deepEqual(await topLinks.locator(".nav-label").allTextContents(), sections);
        for (const name of sections)
            assert.ok(await article.getByRole("link", { name, exact: true }).count(), name);
        await topLinks.getByText("Concept", { exact: true }).click();
        await article.getByRole("heading", { name: "Read from the question at hand" }).waitFor();
        await page.locator("#site-title").click();
        for (const name of ["Features", "Formats", "Library"]) {
            await article.getByRole("link", { name, exact: true }).first().click();
            await article.locator("h1").filter({ hasText: name }).waitFor();
            await article.getByRole("link", { name: "playground home", exact: true }).click();
            await article.locator("h1").filter({ hasText: "dooc playground" }).waitFor();
        }
    });

for (const publication of [false, true]) {
    browserTest(
        `Download selected sidebar branches (${publication ? "offline publication" : "editor"})`,
        (page) => testDocumentDownload(page, root, start, open, publication),
    );
}

browserTest("Split publications preserve navigation, media, fonts and diagram chunks", (page) =>
    testSplitBuild(page, root),
);

for (const product of ["editor", "reader"])
    for (const choice of ["light", "dark", "dark-only"])
        browserTest(`Progressive viewer startup (${product}, ${choice})`, async (page) => {
            const project = join(root, `startup-${product}-${choice}`);
            mkdirSync(project);
            writeFileSync(
                join(project, "dooc.yaml"),
                (choice === "dark-only" ? "system:\n  themes: [dark]\n" : "") +
                    "document:\n  title: Guide\n  url: home.md\n  icon: site.svg\n  children:\n    - document: { title: Other, url: other.md, icon: other.svg }\n",
            );
            for (const name of ["site", "other"])
                writeFileSync(
                    join(project, `${name}.svg`),
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>',
                );
            writeFileSync(join(project, "home.md"), "# Guide\n\nHome body.\n\n![Map](site.svg)\n");
            writeFileSync(join(project, "other.md"), "# Other\n\nOther body.\n");
            await testViewerStartup(page, await start(product, "node", project), product, choice);
        });
