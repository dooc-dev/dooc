import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { buildBundle } from "../../dist/server/build.js";
import { browserTest, open, root, start, urls } from "./browser-fixture.mjs";
import { testContinuousReading } from "./continuous-reading.mjs";
import { testDocumentDownload } from "./document-download.mjs";
import { testEditorLayout } from "./editor-layout.mjs";
import { checkViewerSize } from "./interactive-preview.mjs";
import { testLinkGraph } from "./link-graph.mjs";
import { testTouchLinkPreviews } from "./link-preview-touch.mjs";
import { testLlmCardTouch, testLlmChat } from "./llm.mjs";
import { testPageJump } from "./page-jump.mjs";
import { primaryArticle } from "./reading-surface.mjs";
import {
    testCollapsedPageClicks,
    testSidebarDisclosure,
    testSidebarProjection,
} from "./sidebar-disclosure.mjs";
import { testSplitBuild } from "./split-build.mjs";
import { testSidebarReorder, testUxNavigation } from "./ux-navigation.mjs";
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

for (const runtime of ["node", "web"])
    browserTest(`LLM chat scopes context and protects API keys (${runtime})`, async (page) => {
        const project = join(root, `llm-${runtime}`);
        mkdirSync(join(project, "assets"), { recursive: true });
        mkdirSync(join(project, "skills/review-docs"), { recursive: true });
        writeFileSync(
            join(project, "dooc.yaml"),
            "system:\n  skills: [skills/review-docs/SKILL.md]\ndocument:\n  title: Guide\n  url: home.md\n",
        );
        writeFileSync(
            join(project, "home.md"),
            "# Guide\n\nOriginal paragraph.\n\n## Section\nSection body.\n### Child\nChild body.\n## Next\nExcluded sibling.\n\n- Parent item\n  - Nested item\n\n```md\n# Example inside code\n```\n\nAppendix\n-------\nNotes.\n",
        );
        writeFileSync(
            join(project, "assets/info.svg"),
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
        );
        writeFileSync(
            join(project, "skills/review-docs/SKILL.md"),
            "---\nname: review-docs\ndescription: Review clarity.\n---\nCheck clarity.\n",
        );
        await testLlmChat(
            page,
            await start("editor", runtime, project),
            runtime === "web"
                ? Object.fromEntries(
                      [
                          "dooc.yaml",
                          "home.md",
                          "assets/info.svg",
                          "skills/review-docs/SKILL.md",
                      ].map((file) => [file, readFileSync(join(project, file), "utf8")]),
                  )
                : undefined,
        );
    });

browserTest(
    "LLM conversation card supports touch and small viewports",
    async (page) => {
        await testLlmCardTouch(page, urls.editor);
    },
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
);

for (const publication of [false, true]) {
    browserTest(
        `Download selected sidebar branches (${publication ? "offline publication" : "editor"})`,
        (page) => testDocumentDownload(page, root, start, open, publication),
    );
}

browserTest("Link graph reflows and inspects missing and available pages", (page) =>
    testLinkGraph(page, root, start, open, buildBundle),
);

browserTest("Split publications preserve navigation, media, fonts and diagram chunks", (page) =>
    testSplitBuild(page, root),
);

browserTest(
    "OpenAPI code and file previews switch to Scalar in the editor and offline HTML",
    async (page) => {
        const project = join(root, "openapi");
        mkdirSync(project);
        const yaml = readFileSync(
            new URL("../../dooc-docs/contents/yaml/notes-api.yaml", import.meta.url),
            "utf8",
        );
        const inline = JSON.stringify({
            ...parse(yaml),
            info: { title: "Inline API", version: "1.0" },
        });
        writeFileSync(join(project, "dooc.yaml"), "document: {title: Guide, url: guide.md}\n");
        writeFileSync(join(project, "notes.yaml"), yaml);
        writeFileSync(
            join(project, "guide.md"),
            [
                "# Guide",
                "",
                "~~~json",
                inline,
                "~~~",
                "",
                "![Notes](notes.yaml)",
                "",
                "~~~yaml",
                "project: notes",
                "~~~",
            ].join("\n"),
        );
        const url = await start("editor", "node", project);
        const external = [];
        let loads = 0;
        await page.route(/^https?:/, (route) => {
            const request = new URL(route.request().url());
            if (request.origin !== new URL(url).origin) {
                external.push(request.href);
                return route.abort();
            }
            if (request.pathname.endsWith("/scalar.js")) loads++;
            return route.continue();
        });
        await open(page, url);
        const blocks = page.locator("article .codeblk");
        const toggle = (block) => block.getByRole("button", { name: "OpenAPI viewer" });
        const show = async (block, title) => {
            await block.scrollIntoViewIfNeeded();
            const frame = block.frameLocator("iframe.openapi-frame");
            await frame.getByText(title, { exact: true }).first().waitFor();
            await frame.getByRole("button", { name: /List notes/ }).click();
            await frame.getByText("A list of notes", { exact: true }).first().waitFor();
            assert.equal(await block.locator("pre").isVisible(), false);
        };
        assert.equal(await blocks.count(), 3);
        assert.equal(await toggle(blocks.last()).count(), 0);
        await show(blocks.nth(1), "Notes API");
        assert.equal(loads, 1);
        assert.equal(await toggle(blocks.first()).getAttribute("aria-pressed"), "true");
        const file = blocks.nth(1);
        const source = file.getByRole("button", { name: "YAML", exact: true });
        assert.equal(await source.locator("svg").count(), 1);
        assert.equal(await source.getAttribute("aria-pressed"), "false");
        assert.equal(await toggle(file).innerText(), "OpenAPI");
        assert.equal(await toggle(file).locator("svg").count(), 1);
        const api = file.frameLocator(".openapi-frame");
        const thumb = (element) =>
            getComputedStyle(element, "::-webkit-scrollbar-thumb").backgroundColor;
        assert.equal(await api.locator("html").evaluate(thumb), await file.evaluate(thumb));
        const position = await api.locator("html").evaluate((root) => {
            root.scrollTop = 100;
            return root.scrollTop;
        });
        assert.ok(position > 0);
        const expanded = file.getByRole("button", { name: "Expand code block", exact: true });
        await expanded.click();
        await file.getByRole("button", { name: "Close", exact: true }).waitFor();
        assert.ok(await file.evaluate((block) => block.matches(":popover-open")));
        const viewport = await file.locator("iframe").boundingBox();
        await file.getByRole("button", { name: "Zoom in" }).click();
        const zoomed = await file.locator("iframe").boundingBox();
        assert.ok(
            Math.abs(viewport.width - zoomed.width) < 2 &&
                Math.abs(viewport.height - zoomed.height) < 2,
        );
        assert.equal(
            await file.locator("iframe").evaluate((el) => getComputedStyle(el).zoom),
            "1.25",
        );
        await file.getByRole("button", { name: /Reset zoom/ }).click();
        await api.getByText("A list of notes", { exact: true }).first().waitFor();
        assert.equal(
            await api
                .locator("html")
                .evaluate((el) => getComputedStyle(el, "::-webkit-scrollbar-thumb").borderRadius),
            "8px",
        );
        await page.keyboard.press("Escape");
        assert.equal(await file.evaluate((block) => block.matches(":popover-open")), false);
        const apiFrame = await (await file.locator("iframe").elementHandle()).contentFrame();
        await apiFrame.waitForFunction((top) => scrollY === top, position);
        for (const theme of ["dark", "light"]) {
            await page.locator("#sidebar-theme").click();
            await page.locator(`#theme-picker [data-value="${theme}"]`).click();
            await apiFrame.waitForFunction(
                (value) => getComputedStyle(document.documentElement).colorScheme === value,
                theme,
            );
            assert.equal(await api.locator("html").evaluate(thumb), await file.evaluate(thumb));
            assert.equal(await apiFrame.evaluate(() => scrollY), position);
        }
        await api.getByText("A list of notes", { exact: true }).first().waitFor();
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
            origin: new URL(url).origin,
        });
        await file.locator(".codecopy").click();
        assert.equal(
            (await page.evaluate(() => navigator.clipboard.readText())).trimEnd(),
            yaml.trimEnd(),
        );
        const [download] = await Promise.all([
            page.waitForEvent("download"),
            file.locator("a.resource-download").click(),
        ]);
        assert.equal(readFileSync(await download.path(), "utf8"), yaml);
        await file.locator(".codefold").click();
        assert.equal(await file.locator("iframe").isVisible(), false);
        await file.locator(".codefold").click();
        const checkSize = await checkViewerSize(file);
        await source.click();
        assert.equal(await source.getAttribute("aria-pressed"), "true");
        assert.equal(await file.locator("pre").isVisible(), true);
        await checkSize();
        await expanded.click();
        await file.locator("pre:visible").waitFor();
        await file.getByRole("button", { name: "Zoom out" }).click();
        assert.equal(await file.locator("pre").evaluate((el) => getComputedStyle(el).zoom), "0.8");
        await file.getByRole("button", { name: "Close", exact: true }).click();
        await show(blocks.first(), "Inline API");
        assert.equal(loads, 1);

        const header = page.locator(".pane-actions");
        await header.getByRole("button", { name: "Download page" }).click();
        const [saved] = await Promise.all([
            page.waitForEvent("download"),
            page.getByRole("dialog").getByRole("button", { name: "HTML", exact: true }).click(),
        ]);
        const singlePage = join(root, "openapi-page.html");
        await saved.saveAs(singlePage);
        const publication = join(root, "openapi-publication.html");
        writeFileSync(publication, (await buildBundle(project, { format: "html" })).data);
        await page.context().setOffline(true);
        for (const path of [singlePage, publication]) {
            await page.goto(pathToFileURL(path).href);
            await show(blocks.nth(1), "Notes API");
            await source.click();
            await file.locator("pre").waitFor();
            assert.equal(await source.getAttribute("aria-pressed"), "true");
            await blocks.first().getByRole("button", { name: "JSON", exact: true }).click();
            await blocks.first().locator("pre").waitFor();
        }
        assert.deepEqual(external, []);
        assert.equal(loads, 1);
    },
);

browserTest(
    "Switching to English refreshes open controls without changing document text or filters",
    async (page) => {
        const project = join(root, "ui-language");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            "system: {default_lang: eng}\ndocument:\n  title: Example\n  url: home.md\n  children:\n    - document: {title: Next, url: next.md}\n",
        );
        const text = "\u65e5\u672c\u8a9e";
        writeFileSync(join(project, "home.md"), `# ${text}\n\n\`\`\`js\nconst n = 1;\n\`\`\`\n`);
        writeFileSync(join(project, "next.md"), "Next page.\n");
        const url = await start("editor", "node", project);
        await open(page, url);
        await page.locator("#gear > button").click();
        await page.locator("#opt-llm").check();
        await page.locator("#gear > button").click();
        const language = (code) => page.locator("#ui-language").selectOption(code, { force: true });
        const trigger = page.locator(".codeblk [data-resource-expand]").first();
        await trigger.click();
        const zoom = page.locator(".code-zoom [data-zoom=in]");
        await zoom.click();
        assert.equal(await page.locator("html").getAttribute("lang"), "ja");
        await language("eng");
        assert.equal(await zoom.getAttribute("title"), "Zoom in");
        assert.equal(await trigger.getAttribute("aria-label"), "Close");
        await trigger.click();
        assert.equal(await trigger.getAttribute("title"), "Expand code block");
        assert.equal(
            await page.locator("[data-nav-root-toggle]").getAttribute("title"),
            "Collapse",
        );
        assert.equal(await page.locator(".code-file-button").getAttribute("title"), "Create file");
        assert.equal(
            await page.locator(".llm-messages").getAttribute("aria-label"),
            "Conversation",
        );
        assert.ok((await page.locator("#cm .cm-content").innerText()).includes(text));

        await language("zho");
        await page.goto(new URL("/_format", url).href);
        const display = page.locator("[data-format-display]");
        await display.waitFor();
        assert.equal(await page.locator("html").getAttribute("lang"), "zh");
        await page.locator("[data-subformat-filters]").click();
        await page.locator("[data-filter-add]").click();
        const filter = page.locator("[data-filter-value]");
        await filter.fill("home.md");
        await language("eng");
        assert.equal(await filter.inputValue(), "home.md");
        assert.equal(await display.getAttribute("title"), "Display");
        assert.equal(await page.locator(".format-view-switch").getAttribute("aria-label"), "View");
        await page.reload();
        await display.waitFor();
        assert.equal(await page.locator("html").getAttribute("lang"), "en");
    },
    { locale: "ja-JP" },
);

browserTest("Editor keeps MCP in place on reload", async (page) => {
    await open(page, urls.editor);
    const mcp = page.locator("#sidebar-display #continuous-reading + #open-mcp");
    await page.locator("#open-mcp:enabled").waitFor();
    for (const expanded of [true, false]) {
        if (!expanded) await page.locator("#nav-tools summary").click();
        const position = await mcp.boundingBox();
        const settings = Promise.withResolvers();
        await page.route(
            "**/dooc-client.json",
            async (route) => {
                await settings.promise;
                await route.continue();
            },
            { times: 1 },
        );
        await page.reload({ waitUntil: "domcontentloaded" });
        try {
            assert(await mcp.isVisible());
            assert(await mcp.isDisabled());
            assert.deepEqual(await mcp.boundingBox(), position);
        } finally {
            settings.resolve();
        }
        await page.locator("#open-mcp:enabled").waitFor();
        assert.deepEqual(await mcp.boundingBox(), position);
    }
});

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

browserTest(
    "Navigation preserves the latest click, history entry and external update",
    async (page) => {
        const project = join(root, "ux-navigation");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            "document:\n  title: Handbook\n  url: home.md\n  children:\n    - document: { title: Alpha, url: alpha.md }\n    - document: { title: Beta, url: beta.md }\n    - document: { title: Gamma, url: gamma.md }\n",
        );
        for (const name of ["Home", "Alpha", "Beta", "Gamma"])
            writeFileSync(
                join(project, `${name.toLowerCase()}.md`),
                `# ${name}\n\n${name} body.\n`,
            );
        const url = await start("editor", "node", project);
        await testUxNavigation(page, url);
        const rootToggle = page.locator("[data-nav-root-toggle]");
        await rootToggle.click();
        assert.equal(await rootToggle.getAttribute("data-expansion"), "closed");
        await rootToggle.click();
        assert.equal(await rootToggle.getAttribute("data-expansion"), "children");
        await testSidebarReorder(page, url);
    },
);

for (const mode of ["editor", "reader", "standalone"]) {
    browserTest(`Continuous reading follows the sidebar tree (${mode})`, async (page) => {
        const project = join(root, `continuous-${mode}`);
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            `system: { default_lang: eng }
document:
  title: Handbook
  url: home.md
  children:
    - document:
        title: Guide
        url: guide.md
        children:
          - document:
              title: Details
              url: details.md
              children:
                - document: { title: Example, url: example.html }
    - document: { title: Index, url: index.md }
`,
        );
        for (const name of ["Home", "Guide", "Details", "Index"])
            writeFileSync(
                join(project, `${name.toLowerCase()}.md`),
                `# ${name}\n\n${["Details", "Index"].includes(name) ? `${name} introduction.\n\n![Map](map.svg)\n\n${name} after the map.\n\n` : ""}${(`${name} paragraph.\n\n`).repeat(35)}\n## Shared heading\n`,
            );
        writeFileSync(
            join(project, "map.svg"),
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120"><path d="M0 60h320" stroke="gray"/></svg>',
        );
        writeFileSync(
            join(project, "example.html"),
            "<html><body><h1>Example</h1><p>A linked file page.</p></body></html>",
        );
        mkdirSync(join(project, "locales/jpn"), { recursive: true });
        for (const name of ["guide", "details"])
            writeFileSync(
                join(project, `locales/jpn/${name}.md`),
                `# Translated ${name}\n\n${"Translated paragraph.\n\n".repeat(10)}`,
            );
        const published = mode === "standalone";
        let url;
        if (published) {
            const file = join(project, "index.html");
            writeFileSync(file, (await buildBundle(project, { format: "html" })).data);
            url = `${pathToFileURL(file).href}#/guide`;
            await page.context().setOffline(true);
        } else {
            url = new URL("guide?lang=eng", await start(mode, "node", project)).href;
        }
        await open(page, url, mode === "editor");
        await testContinuousReading(page, mode);
        if (mode === "editor") {
            assert.match(
                readFileSync(join(project, "guide.md"), "utf8"),
                /Draft kept while reading/,
            );
            assert.doesNotMatch(
                readFileSync(join(project, "details.md"), "utf8"),
                /Draft kept while reading/,
            );
        }
    });
}

for (const mode of ["editor", "reader", "standalone"])
    browserTest(
        `Space + arrow page jumps and collapsed sidebar icon navigation (${mode})`,
        async (page) => {
            const project = join(root, `page-jump-${mode}`);
            mkdirSync(project);
            writeFileSync(
                join(project, "dooc.yaml"),
                `document:
  title: Handbook
  url: home.md
  children:
    - document:
        title: Alpha
        url: alpha.md
        children:
          - document:
              title: Alpha One
              url: alpha-one.md
              children:
                - document: { title: Deep, url: deep.md }
          - document: { title: Alpha Two, url: alpha-two.md }
    - document: { title: Beta, url: beta.md }
    - document: { title: Gamma, url: gamma.md }
`,
            );
            for (const name of ["Home", "Alpha", "Alpha One", "Alpha Two", "Deep", "Beta", "Gamma"])
                writeFileSync(
                    join(project, `${name.toLowerCase().replaceAll(" ", "-")}.md`),
                    `# ${name}\n\n${`${name} body.\n\n`.repeat(40)}`,
                );
            if (mode === "standalone") {
                const output = join(root, "page-jump.html");
                writeFileSync(output, (await buildBundle(project, { format: "html" })).data);
                await testPageJump(page, pathToFileURL(output).href, false, false);
            } else await testPageJump(page, await start(mode, "node", project), mode === "editor");
            await testSidebarDisclosure(page);
            await testSidebarProjection(page);
            await testCollapsedPageClicks(page);
        },
    );
