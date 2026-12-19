import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { unzipSync } from "fflate";
import { chromium } from "playwright";
import { parse } from "yaml";
import { normalizeDrawioSvg } from "../../dist/engine/compiler/drawio.js";
import { figureSrcdoc } from "../../dist/engine/core/figure-frame.js";
import { parseHtml, parseSvg } from "../../dist/engine/core/figure-markup.js";
import { parseApplicationOptions, runApplication } from "../../dist/server/application.js";
import { buildBundle } from "../../dist/server/build.js";
import { createDevWorkspace } from "../dev-workspace.ts";
import { testContinuousReading } from "./continuous-reading.mjs";
import { testDocumentDownload } from "./document-download.mjs";
import {
    testDocumentVersionDrafts,
    testDocumentVersionLayout,
    testDocumentVersionReader,
} from "./document-versions.mjs";
import { testEditorButtons } from "./editor-buttons.mjs";
import { testEditorLayout, toggleSplitView } from "./editor-layout.mjs";
import { testEditorPresence, testWebPresence } from "./editor-presence.mjs";
import { testFileViewers } from "./file-viewers.mjs";
import {
    testBranchConflicts,
    testBranchMenu,
    testConflictPager,
    testGitConsole,
    testHeaderCommit,
    testHeaderPullRequests,
} from "./git-console.mjs";
import { testInteractivePreview } from "./interactive-preview.mjs";
import { testLinkGraph } from "./link-graph.mjs";
import { testTouchLinkPreviews } from "./link-preview-touch.mjs";
import { testLlmCardTouch, testLlmChat } from "./llm.mjs";
import { testEmptyManifestSettings, testManifestSettings } from "./manifest-settings.mjs";
import { testPageJump } from "./page-jump.mjs";
import { primaryArticle } from "./reading-surface.mjs";
import {
    testCollapsedPageClicks,
    testSidebarDisclosure,
    testSidebarProjection,
} from "./sidebar-disclosure.mjs";
import {
    testEditorResizeRange,
    testPanelResizeFocus,
    testRemovalFileTree,
    testRootContents,
    testSidebarEditing,
    testSubformatDrafts,
} from "./sidebar-drafts.mjs";
import { testSidebarMarkdown, testWebSidebarMarkdown } from "./sidebar-markdown.mjs";
import { testSplitBuild } from "./split-build.mjs";
import { testSidebarReorder, testUxNavigation } from "./ux-navigation.mjs";
import { testViewerStartup } from "./viewer-startup.mjs";
import {
    testBrowserMcp,
    testBrowserWorkspace,
    testSocketWorkspace,
    testUnavailableWorkspaceBranch,
    testWorkerModes,
} from "./workspace-browser.mjs";
import { testWorkspaceFolder } from "./workspace-folder.mjs";

const root = mkdtempSync(join(tmpdir(), "dooc-browser-test-"));
const applications = [];
const urls = {};
const styles = {};
let browser;

async function start(product, runtime, project, extra = [], development = false) {
    const probe = createServer();
    await new Promise((resolve, reject) => {
        probe.once("error", reject);
        probe.listen(0, "127.0.0.1", resolve);
    });
    const { port } = probe.address();
    await new Promise((resolve, reject) =>
        probe.close((error) => (error ? reject(error) : resolve())),
    );
    const options = parseApplicationOptions(product, [
        "run",
        ...(runtime === "node" ? [project] : []),
        "--port",
        String(port),
        ...extra,
    ]);
    applications.push(await runApplication(options, development));
    return `http://localhost:${port}/`;
}

async function open(page, url, editor = true) {
    await page.goto(url);
    await page.waitForSelector(editor ? "#cm .cm-content" : "main article");
    await page.evaluate(() => document.fonts.ready);
}

async function waitForCollapsedSidebar(page) {
    await page.waitForFunction(() => {
        const sidebar = document.getElementById("sidebar");
        // The border and integer rounding let clientWidth reach 52 while still moving.
        return (
            document.body.classList.contains("sidebar-closed") &&
            sidebar.getBoundingClientRect().width === 52 &&
            !sidebar
                .getAnimations({ subtree: true })
                .some((animation) => animation.transitionProperty === "width")
        );
    });
}

before(
    async () => {
        const project = join(root, "workspace");
        createDevWorkspace(project);
        urls.editor = await start("editor", "node", project);
        urls.reader = await start("reader", "node", project, ["--versions", "*"]);
        urls.latest = await start("reader", "node", project);
        urls.web = await start("editor", "web", project);
        browser = await chromium.launch();
        const page = await browser.newPage();
        try {
            for (const mode of ["editor", "reader"]) {
                await open(page, urls[mode], mode === "editor");
                styles[mode] = await page
                    .locator("style")
                    .evaluateAll((elements) =>
                        elements.map((element) => element.outerHTML).join(""),
                    );
            }
        } finally {
            await page.close();
        }
    },
    { timeout: 120_000 },
);

after(async () => {
    try {
        await browser?.close();
        for (const application of applications) await application.close();
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

function browserTest(name, run, options = {}) {
    test(name, { timeout: 120_000 }, async (t) => {
        const context = await browser.newContext({
            viewport: { width: 1440, height: 1000 },
            ...options,
        });
        // Keep the shared playground, but release each case's private servers and file watchers.
        const shared = applications.length;
        t.after(async () => {
            await context.close();
            for (const application of applications.splice(shared)) await application.close();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(30_000);
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await run(page);
        assert.deepEqual(errors, [], "Browser scripts must not raise uncaught errors");
    });
}

browserTest("File viewers preserve layout, install, update, hot swap and publish offline", (page) =>
    testFileViewers(page, root, start, open, buildBundle),
);

browserTest("Embedded editor buttons call the host and expand within one sidebar row", (page) =>
    testEditorButtons(page, urls),
);

browserTest(
    "Editor presence supports manual and injected connections across independent workspaces",
    (page) => testEditorPresence(page, root, start, open),
);

browserTest(
    "Editor presence prefills partial hosting settings and leaves on browser workspace switch",
    (page) => testWebPresence(page, urls.web),
);

browserTest(
    "Expanded interactive figures retain input, focus and running scripts across reader surfaces",
    (page) => testInteractivePreview(page, root, start, open, buildBundle),
    { hasTouch: true },
);

browserTest(
    "Branch menu fetches and deletes locally and merges into the selected worktree",
    (page) => testBranchMenu(page, root, start),
);

browserTest("Header commit keeps the editor open and respects staged changes", (page) =>
    testHeaderCommit(page, root, start),
);

browserTest(
    "Header pull requests open with one press and merge selected changes in the editor",
    (page) => testHeaderPullRequests(page, root, start),
);

browserTest("Conflict pager stays fixed across digit boundaries and accepts direct jumps", (page) =>
    testConflictPager(page, root, start),
);

browserTest("Branch conflicts resolve inline in a single editor pane", (page) =>
    testBranchConflicts(page, root, start),
);

browserTest(
    "Git console commits the reviewed index and takes a document PR through review and merge",
    (page) => testGitConsole(page, root, start),
);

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

async function inject(page, file) {
    const result = await build({
        entryPoints: [fileURLToPath(new URL(`${file}.mjs`, import.meta.url))],
        bundle: true,
        write: false,
        format: "iife",
    });
    await page.addScriptTag({ content: result.outputFiles[0].text });
}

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
            await toggle(block).click();
            const frame = block.frameLocator("iframe.openapi-frame");
            await frame.getByText(title, { exact: true }).first().waitFor();
            await frame.getByRole("button", { name: /List notes/ }).click();
            await frame.getByText("A list of notes", { exact: true }).first().waitFor();
            assert.equal(await block.locator("pre").isVisible(), false);
        };
        assert.equal(await blocks.count(), 3);
        assert.equal(await toggle(blocks.last()).count(), 0);
        assert.equal(loads, 0);
        await show(blocks.nth(1), "Notes API");
        assert.equal(await toggle(blocks.first()).getAttribute("aria-pressed"), "false");
        const file = blocks.nth(1);
        assert.equal(await toggle(file).innerText(), "");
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
        await toggle(file).click();
        assert.equal(await file.locator("pre").isVisible(), true);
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

async function blank(page, mode = "editor") {
    const url = new URL("__browser-test", urls[mode]).href;
    await page.route(url, (route) =>
        route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><head><meta charset="utf-8">${styles[mode]}</head><body class="${mode === "editor" ? "edit" : ""}"></body></html>`,
        }),
    );
    await page.goto(url);
}

browserTest("Document roots, included editors and standalone redirects", async (page) => {
    const project = join(root, "document-tree");
    mkdirSync(join(project, "child"), { recursive: true });
    writeFileSync(
        join(project, "dooc.yaml"),
        `document:
  title: Handbook
  children:
    - document:
        title: Reference
        url: child/dooc.yaml
    - document:
        title: Shortcut
        url: /child
    - document:
        title: Website
        url: https://example.com/
`,
    );
    writeFileSync(join(project, "child/dooc.yaml"), "document:\n  title: Guide\n  url: guide.md\n");
    writeFileSync(join(project, "child/guide.md"), "# Child guide\n\n![](example.txt)\n");
    writeFileSync(join(project, "child/example.txt"), "Child content\n");
    const url = await start("editor", "node", project);
    await open(page, url);
    await page.locator("main .idx").waitFor();
    await page.locator('#site-title.cur[aria-current="page"]').waitFor();
    assert.equal(
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Handbook$/ })
            .count(),
        0,
    );
    assert.equal(
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Website$/ })
            .getAttribute("data-jump-url"),
        "https://example.com/",
    );
    assert.match(await page.locator("main").textContent(), /Reference/);
    assert.deepEqual(
        await page.locator(primaryArticle).locator("h1:visible").allTextContents(),
        [],
    );
    await page
        .locator("#nav-groups a")
        .filter({ hasText: /^Reference$/ })
        .click();
    await page.locator('[data-file="child/example.txt"]').first().waitFor();
    await page.locator("#site-title:not(.cur):not([aria-current])").waitFor();
    assert.match(await page.locator("#cm .cm-content").textContent(), /example\.txt/);
    assert.match(await page.locator("main").textContent(), /Child content/);
    await page.locator("#site-title").click();
    await page.waitForURL((current) => !current.pathname.endsWith("/child"));
    await page.locator('#site-title.cur[aria-current="page"]').waitFor();
    await page.locator("main .idx").waitFor();
    assert.equal(await page.locator("#nav-groups a.cur").count(), 0);
    assert.match(await page.locator("main").textContent(), /Reference/);
    for (const redirect of [false, true]) {
        if (redirect) {
            const file = join(project, "dooc.yaml");
            writeFileSync(
                file,
                readFileSync(file, "utf8").replace(
                    "  title: Handbook",
                    "  title: Handbook\n  url: redirect:first",
                ),
            );
        }
        const result = await buildBundle(project, { format: "html" });
        const file = join(root, redirect ? "redirect.html" : "index.html");
        writeFileSync(file, result.data);
        await page.goto(pathToFileURL(file).href);
        await page.locator(primaryArticle).waitFor();
        if (redirect) {
            await page.waitForURL((current) => current.hash === "#/child");
            assert.match(await page.locator("main").textContent(), /Child content/);
            assert.equal(await page.locator("#site-title").getAttribute("aria-current"), null);
            await page.locator("#site-title").click();
            await page.waitForURL((current) => current.hash === "#/child");
        } else {
            assert.match(await page.locator("main").textContent(), /Reference/);
            assert.deepEqual(
                await page.locator(primaryArticle).locator("h1:visible").allTextContents(),
                [],
            );
            assert.equal(new URL(page.url()).hash, "");
            await page.locator('#site-title.cur[aria-current="page"]').waitFor();
            await page
                .locator("#nav-groups a")
                .filter({ hasText: /^Reference$/ })
                .click();
            await page.locator("#site-title:not(.cur):not([aria-current])").waitFor();
            await page.locator("#site-title").press("Enter");
            await page.locator('#site-title.cur[aria-current="page"]').waitFor();
            assert.equal(new URL(page.url()).hash, "#/");
        }
    }
});

browserTest("CLI document links and reloads at /client, /server and /mcp", async (page) => {
    const project = join(root, "document-routes");
    mkdirSync(project);
    const names = ["client", "server", "mcp"];
    writeFileSync(
        join(project, "dooc.yaml"),
        "document:\n  title: Handbook\n  url: home.md\n  children:\n" +
            names.map((name) => `    - document: {title: ${name}, url: ${name}.md}\n`).join(""),
    );
    writeFileSync(join(project, "home.md"), "Handbook home.\n");
    for (const name of names) writeFileSync(join(project, `${name}.md`), `Document for ${name}.\n`);
    const url = await start("reader", "node", project);
    await open(page, url, false);
    for (const name of names) {
        await page.locator(`#nav-docs a[title="${name}"]`).click();
        await page.waitForURL((url) => url.pathname === `/${name}`);
        await page.reload();
        await page
            .locator("main article")
            .filter({ hasText: `Document for ${name}.` })
            .waitFor();
    }
});

browserTest("Root document header navigation and title editing", async (page) => {
    const project = join(root, "root-header");
    mkdirSync(project);
    writeFileSync(
        join(project, "dooc.yaml"),
        "document:\n  title: Handbook\n  url: cover.md\n  children:\n    - document:\n        title: Guide\n        url: guide.md\n",
    );
    writeFileSync(join(project, "cover.md"), "# Authored heading\n\nWelcome to the handbook.\n");
    writeFileSync(join(project, "guide.md"), "Read the guide.\n");
    for (const product of ["editor", "reader"]) {
        const url = await start(product, "node", project);
        await open(page, `${url}?lang=eng`, product === "editor");
        assert.deepEqual(await page.locator("main h1").allTextContents(), ["Authored heading"]);
        await page.locator('#site-title.cur[aria-current="page"]').waitFor();
        assert.equal(
            new URL(await page.locator("#site-title").getAttribute("href"), url).pathname,
            "/",
        );
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Guide$/ })
            .click();
        await page.locator("#site-title:not(.cur):not([aria-current])").waitFor();
        await page.locator("#site-title").press("Enter");
        await page.locator('#site-title.cur[aria-current="page"]').waitFor();
        await page.waitForFunction(() =>
            document.querySelector("main")?.textContent.includes("Welcome to the handbook"),
        );
        assert.equal(await page.locator("#nav-groups a.cur").count(), 0);
        assert.equal(new URL(page.url()).searchParams.get("lang"), "eng");
        if (product !== "editor") continue;
        await page.locator("#site-title").press("F2");
        const input = page.locator('#site-title input[name="title"]');
        await input.fill("Cancelled title");
        await input.click();
        assert.equal(await page.locator("#site-title").getAttribute("href"), null);
        await input.press("Escape");
        assert.equal(await page.locator("#site-title").textContent(), "Handbook");
        await page.locator("#site-title").press("F2");
        await input.fill("Updated handbook");
        await input.press("Enter");
        await page
            .locator("#site-title[href]")
            .filter({ hasText: /^Updated handbook$/ })
            .waitFor();
        assert.equal(await page.locator("#site-title").getAttribute("aria-current"), "page");
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Guide$/ })
            .click();
        await page.locator("#site-title:not(.cur)").waitFor();
        await page.locator("#site-title").dblclick();
        await input.press("Escape");
        await page.locator('#site-title.cur[aria-current="page"]').waitFor();
    }
});

browserTest(
    "Page validation runs by shortcut and automatically without manual buttons",
    async (page) => {
        const project = join(root, "validation-controls");
        mkdirSync(project);
        writeFileSync(join(project, "dooc.yaml"), "document: { title: Guide, url: guide.md }\n");
        writeFileSync(join(project, "guide.md"), "Original body.\n");
        await open(page, await start("editor", "node", project));
        await page.evaluate(() => {
            const connection = window.__doocConnections.items.get(window.__doocConnections.active);
            const fetch = connection.fetch;
            window.validations = [];
            connection.fetch = async (input, init) => {
                const response = await fetch(input, init);
                if (new URL(input, location.href).pathname.endsWith("/api/code-tool")) {
                    const request = JSON.parse(init.body);
                    if (response.ok && request.action === "validate")
                        window.validations.push(request.body);
                }
                return response;
            };
        });
        const editor = page.locator("#cm .cm-content");
        await editor.press("Shift+Alt+f");
        await page.waitForFunction(() => window.validations.length === 1);
        const gear = page.locator("#gear > button");
        await gear.click();
        assert.equal(await page.getByRole("button", { name: "Validate and apply" }).count(), 0);
        await page.locator("#opt-autovalidate").check();
        await gear.click();
        await editor.press("Control+End");
        await page.keyboard.insertText("Check automatically.");
        await page.waitForFunction(() =>
            window.validations.some((body) => body.includes("Check automatically.")),
        );
    },
);

browserTest("Save messages appear only on failure and clear after retry", async (page) => {
    const project = join(root, "save-feedback");
    mkdirSync(project);
    writeFileSync(join(project, "dooc.yaml"), "document:\n  title: Guide\n  url: guide.md\n");
    writeFileSync(join(project, "guide.md"), "Original body.\n");
    await open(page, `${await start("editor", "node", project)}?lang=eng`);
    const gear = page.locator("#gear > button");
    const save = page.locator("#save");
    const auto = page.locator("#opt-autosave");
    assert.equal(await save.isVisible(), false);
    assert.equal(await auto.isChecked(), true);
    assert.equal(await page.locator("#validate, .cm-textfile-validate").count(), 0);
    await gear.click();
    await auto.uncheck();
    assert.equal(await save.isVisible(), true);
    await page.reload();
    await save.waitFor();
    assert.equal(await auto.isChecked(), false);
    const editor = page.locator("#cm .cm-content");
    await page.evaluate(() => {
        const connection = window.__doocConnections.items.get(window.__doocConnections.active);
        const fetch = connection.fetch;
        connection.fetch = (input, init) => {
            const path = new URL(input, location.href).pathname;
            if (path.endsWith("/api/render")) window.previewRequest = JSON.parse(init.body);
            if (path.endsWith("/api/save")) {
                window.saveRequest = JSON.parse(init.body);
                return Promise.resolve(Response.json({ error: "Disk full" }, { status: 503 }));
            }
            return fetch(input, init);
        };
        window.restoreSaveFetch = () => {
            connection.fetch = fetch;
        };
    });
    await editor.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\nEdited body.");
    await page.waitForFunction(() => window.previewRequest?.body.includes("Edited body."));
    assert.deepEqual(await page.evaluate(() => Object.keys(window.previewRequest).sort()), [
        "body",
        "file",
        "textfiles",
    ]);
    assert.equal(await page.locator("#status").textContent(), "");
    await page.locator("#save").click();
    await page.locator("#status.err").filter({ hasText: "Disk full" }).waitFor();
    assert.equal(await page.evaluate(() => window.saveRequest.baseRaw), "Original body.\n");
    assert.equal(readFileSync(join(project, "guide.md"), "utf8"), "Original body.\n");
    await editor.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\nKept after failure.");
    assert.match(await page.locator("#status.err").textContent(), /Disk full/);
    await page.evaluate(() => window.restoreSaveFetch());
    await page.locator("#save").click();
    await page.waitForFunction(() => document.getElementById("save").dataset.state === "saved");
    assert.equal(await page.locator("#status").textContent(), "");
    assert.equal(await page.locator("#status.err").count(), 0);
    assert.match(readFileSync(join(project, "guide.md"), "utf8"), /Kept after failure/);
    await editor.press("Control+End");
    await page.keyboard.insertText("\nSave when enabled.");
    await gear.click();
    await auto.check();
    assert.equal(await save.isVisible(), false);
    await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
    assert.match(readFileSync(join(project, "guide.md"), "utf8"), /Save when enabled/);
    await page.reload();
    await editor.waitFor();
    assert.equal(await auto.isChecked(), true);
    assert.equal(await save.isVisible(), false);
});

browserTest("Uploaded SVG previews load automatically in the editor and reader", async (page) => {
    const project = join(root, "uploaded-preview");
    mkdirSync(project);
    writeFileSync(join(project, "dooc.yaml"), "document:\n  title: Uploads\n  url: guide.md\n");
    writeFileSync(join(project, "guide.md"), "![Uploaded SVG](files/svg/uploaded.svg)\n");
    await open(page, await start("editor", "node", project));
    await page.evaluate(() => {
        window.uploadDocument = document;
    });
    await page.locator("#nav-files").evaluate((target) => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><!--${"x".repeat(100_001)}--><rect id="uploaded-shape" width="400" height="240" fill="#356cab"/></svg>`;
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([svg], "uploaded.svg", { type: "image/svg+xml" }));
        target.dispatchEvent(
            new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }),
        );
    });
    const placement = page.getByRole("dialog", { name: "Add files" });
    await placement.getByLabel("Destination folder").fill("files/svg");
    await placement.getByRole("button", { name: "Add files" }).click();
    const frame = page.frameLocator('iframe[data-doc-figure-frame="svg"]:visible');
    await frame.locator("#uploaded-shape").waitFor();
    assert.equal(await page.evaluate(() => window.uploadDocument === document), true);
    assert.equal(await page.locator("[data-figure-preview] > button:visible").count(), 0);
    assert(
        readFileSync(join(project, "files/svg/uploaded.svg"), "utf8").includes("uploaded-shape"),
    );
    await open(page, await start("reader", "node", project), false);
    await frame.locator("#uploaded-shape").waitFor();
    assert.equal(await page.locator("[data-figure-preview] > button:visible").count(), 0);
});

browserTest(
    "File drops resolve identical sources by path and preserve cancelled imports",
    async (page) => {
        const project = join(root, "file-placement");
        mkdirSync(join(project, "brand"), { recursive: true });
        mkdirSync(join(project, "archive"));
        writeFileSync(
            join(project, "dooc.yaml"),
            "system: { files: { upload_directory: inbox } }\ndocument: { title: Field notes, url: guide.md }\n",
        );
        writeFileSync(join(project, "guide.md"), "# Field notes\n");
        const svg = '<svg viewBox="0 0 24 12"><circle r="4"/></svg>';
        for (const folder of ["archive", "brand"])
            writeFileSync(join(project, folder, "mark.svg"), svg);
        await open(page, await start("editor", "node", project));
        const drop = (target, files) =>
            target.evaluate((el, entries) => {
                const dataTransfer = new DataTransfer();
                for (const [name, text] of entries) dataTransfer.items.add(new File([text], name));
                el.dispatchEvent(
                    new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }),
                );
            }, files);
        await drop(page.locator("#site-icon-slot"), [["mark.svg", svg]]);
        const review = page.getByRole("dialog", { name: "Add files" });
        const choose = review.getByLabel("Use existing path for mark.svg");
        await choose.waitFor();
        assert.equal(await choose.inputValue(), "");
        await review.getByRole("button", { name: "Add files" }).click();
        assert.equal(await review.isVisible(), true);
        await choose.selectOption("brand/mark.svg");
        await review.getByRole("button", { name: "Add files" }).click();
        await page
            .locator('#site-icon-slot img[data-theme-variant="light"][src]')
            .waitFor({ state: "attached" });
        assert.equal(
            parse(readFileSync(join(project, "dooc.yaml"), "utf8")).document.icon.light,
            "brand/mark.svg",
        );
        assert.equal(readFileSync(join(project, "brand/mark.svg"), "utf8"), svg);
        const external = ["outside.md", "External draft"];
        await drop(page.locator("#nav-tools"), [external]);
        await review.getByLabel("Destination folder").fill("incoming/new");
        await review.getByRole("button", { name: "Cancel" }).click();
        assert.equal(existsSync(join(project, "incoming")), false);
        assert.equal(existsSync(join(project, "files")), false);
        await page.locator("#nav-files a").click();
        await drop(page.locator("#files-manager:visible"), [external]);
        assert.equal(await review.getByLabel("Destination folder").inputValue(), "inbox");
        await review.getByRole("button", { name: "Cancel" }).click();
        assert.equal(existsSync(join(project, "inbox")), false);
        await drop(page.locator("#nav-tools"), [
            ["guide.md", "# Field notes\n"],
            external,
            ["tides.csv", "Height\n1.8\n"],
        ]);
        await review.getByLabel("Folder for tides.csv").fill("data");
        await review.getByRole("button", { name: "Add files" }).click();
        await page.locator('#files-manager button[aria-label="inbox"]').waitFor();
        assert.equal(readFileSync(join(project, "data/tides.csv"), "utf8"), "Height\n1.8\n");
        assert.equal(readFileSync(join(project, "inbox/outside.md"), "utf8"), external[1]);
        assert.equal(existsSync(join(project, "inbox/guide.md")), false);
        await drop(page.locator("#nav-docs"), [external]);
        await page.locator("#nav-docs .nav-link").filter({ hasText: "outside" }).waitFor();
        assert.equal(
            parse(readFileSync(join(project, "dooc.yaml"), "utf8")).document.children[0].document
                .url,
            "inbox/outside.md",
        );
        await page.locator("#site-icon-slot .nav-icon-pick").click();
        const picker = page.getByRole("dialog", { name: "Choose an icon" });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme: "dark" });
        await picker.getByRole("searchbox").fill("brand");
        assert.equal(await picker.locator(".icon-picker-grid button:visible").count(), 1);
        assert.equal(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
        await page.keyboard.press("Escape");
    },
);

const luminance = (color) => {
    const channels = color
        .match(/[\d.]+/g)
        .slice(0, 3)
        .map((value) => {
            const channel = Number(value) / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
};

const textContrast = (text, surface) => {
    const foreground = luminance(text);
    const background = luminance(surface);
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
};

browserTest(
    "Figure labels remain readable with an explicit theme opposite to the system",
    async (page) => {
        const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
        const errors = [];
        const note = "dooc-docs/contents/html/note.html";
        const delivery = "sample/dooc-sample-project/contents/html/delivery.html";
        const drawing = "dooc-docs/contents/svg/hosting.drawio.svg";
        const hosting = normalizeDrawioSvg("hosting", source(drawing));
        const samples = [
            [parseHtml(note, source(note), errors), ".badge", ".release-note"],
            [parseHtml(delivery, source(delivery), errors), ".done", ".done"],
            [parseSvg(drawing, hosting.markup, errors), "text", "rect"],
        ];
        assert.deepEqual(errors, []);
        for (const theme of ["light", "dark"]) {
            await page.emulateMedia({ colorScheme: theme === "dark" ? "light" : "dark" });
            for (const [figure, label, surface] of samples) {
                await page.setContent(figureSrcdoc(figure, theme));
                const [text, background] = await page.evaluate(
                    ([label, surface]) => {
                        const svg = !!document.querySelector("svg[data-doc-figure]");
                        const style = (selector) =>
                            getComputedStyle(document.querySelector(selector));
                        return [
                            svg ? style(label).fill : style(label).color,
                            svg ? style(surface).fill : style(surface).backgroundColor,
                        ];
                    },
                    [label, surface],
                );
                const context = `${figure.title} in ${theme}: ${text} on ${background}`;
                if (figure.kind === "svg")
                    assert.equal(luminance(background) < 0.5, theme === "dark", context);
                assert(textContrast(text, background) >= 4.5, context);
            }
        }
    },
);

browserTest("HTML file pages include body margins and use a readable caption", async (page) => {
    const project = join(root, "gallery");
    const file = "contents/html/welcome.html";
    mkdirSync(join(project, "contents/html"), { recursive: true });
    writeFileSync(
        join(project, file),
        readFileSync(new URL(`../../sample/dooc-sample-urls/${file}`, import.meta.url)),
    );
    writeFileSync(
        join(project, "dooc.yaml"),
        `document:
  title: Gallery
  children:
    - document: { title: Welcome, url: ${file} }
`,
    );
    await page.goto(await start("reader", "node", project));
    await page
        .locator("#nav-docs a")
        .filter({ hasText: /^Welcome$/ })
        .click();
    const iframe = page.locator('main iframe[data-doc-figure-frame="html"]');
    const frame = await (await iframe.elementHandle()).contentFrame();
    await frame.locator("main p:last-child").waitFor();
    assert.equal(await page.locator("main figcaption").innerText(), file);
    for (const width of [1440, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: width === 390 ? "dark" : "light" });
        await frame.waitForFunction(() => {
            const end = document.querySelector("main p:last-child").getBoundingClientRect().bottom;
            const height = document.documentElement.getBoundingClientRect().height;
            return end <= innerHeight && Math.abs(height - innerHeight) <= 1;
        });
    }
});

browserTest("Website iframe text remains readable across light and dark themes", async (page) => {
    const html = readFileSync(new URL("../fixtures/iframe.html", import.meta.url));
    const website = createHttpServer((_req, res) => {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
    });
    await new Promise((resolve, reject) => {
        website.once("error", reject);
        website.listen(0, "127.0.0.1", resolve);
    });
    applications.push({ close: () => new Promise((resolve) => website.close(resolve)) });
    const project = join(root, "iframe-themes");
    mkdirSync(project);
    writeFileSync(
        join(project, "dooc.yaml"),
        `document:
  title: Handbook
  children:
    - document: { title: Website, url: "http://127.0.0.1:${website.address().port}/" }
`,
    );
    for (const product of ["editor", "reader"]) {
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.goto(await start(product, "node", project));
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Website$/ })
            .click();
        const iframe = page.locator("main iframe.document-web-frame");
        const frame = await (await iframe.elementHandle()).contentFrame();
        await frame.getByRole("heading", { name: "Iframe test page" }).waitFor();
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            for (const colorScheme of ["light", "dark", "light"]) {
                await page.emulateMedia({ colorScheme });
                await frame.waitForFunction(
                    (scheme) => matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
                    colorScheme,
                );
                const colors = await frame.evaluate(() => ({
                    text: getComputedStyle(document.querySelector("p")).color,
                    background: getComputedStyle(document.documentElement).backgroundColor,
                }));
                assert.equal(colors.background, "rgba(0, 0, 0, 0)");
                const contrast = textContrast(
                    colors.text,
                    await iframe.evaluate((element) => getComputedStyle(element).backgroundColor),
                );
                assert(
                    contrast >= 4.5,
                    `${product} at ${width}px in ${colorScheme}: iframe text contrast ${contrast.toFixed(2)}`,
                );
            }
        }
    }
});

browserTest("Document link titles, gestures and external confirmations", async (page) => {
    const project = join(root, "document-links");
    mkdirSync(join(project, "child"), { recursive: true });
    writeFileSync(
        join(project, "dooc.yaml"),
        `document:
  title: Linked handbook
  children:
    - document:
        title: Guide
        url: guide.md
    - document:
        title: Reference
        url: child/dooc.yaml
    - document:
        title: Website
        url: https://example.test/site?a=1&b=2
        icon: web.svg
    - document:
        title: Notes
        url: notes.txt
    - document:
        title: Guide shortcut
        url: /guide
    - document:
        title: First page
        url: redirect:first
        children:
          - document:
              title: First child
              url: first.md
`,
    );
    writeFileSync(join(project, "guide.md"), "Guide body.\n");
    writeFileSync(join(project, "notes.txt"), "A local file preview.\n");
    writeFileSync(join(project, "first.md"), "First child body.\n");
    writeFileSync(
        join(project, "child/dooc.yaml"),
        "document:\n  title: Reference\n  url: guide.md\n",
    );
    writeFileSync(join(project, "child/guide.md"), "Child guide.\n");
    writeFileSync(
        join(project, "web.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>',
    );
    let frameReady = Promise.resolve();
    await page.context().route("https://example.test/**", async (route) => {
        await frameReady;
        await route.fulfill({
            contentType: "text/html",
            body: readFileSync(new URL("../fixtures/iframe.html", import.meta.url), "utf8"),
        });
    });
    const website = () => page.locator("#nav-groups a").filter({ hasText: /^Website$/ });
    const confirm = () => page.getByRole("dialog", { name: "Open externally?" });
    const embedded = async () => {
        await page
            .frameLocator("main iframe.document-web-frame")
            .getByRole("heading", { name: "Iframe test page" })
            .waitFor();
        assert.equal(await confirm().count(), 0);
        assert.equal(await page.locator(".document-web-notice:visible").count(), 0);
        assert.equal(await page.locator("[data-web-open]:visible").count(), 0);
        assert.equal(await page.locator("#sidebar").isVisible(), true);
        assert.equal(
            await page.locator("main .page-actions:visible, main .pane-actions:visible").count(),
            0,
        );
        const bounds = await page.locator("main iframe.document-web-frame").evaluate((frame) => {
            const pane = frame.closest(".preview-pane, main");
            const sidebar = document.querySelector("#sidebar");
            const sidebarRect = sidebar.getBoundingClientRect();
            return {
                frame: frame.getBoundingClientRect().toJSON(),
                pane: pane.getBoundingClientRect().toJSON(),
                sidebarVisible: sidebar.contains(
                    document.elementFromPoint(sidebarRect.left + sidebarRect.width / 2, 18),
                ),
                border: getComputedStyle(frame).borderWidth,
                overflow:
                    pane.scrollWidth > pane.clientWidth || pane.scrollHeight > pane.clientHeight,
            };
        });
        for (const edge of ["left", "top", "right", "bottom"])
            assert.ok(
                Math.abs(bounds.frame[edge] - bounds.pane[edge]) < 1,
                `Iframe fills the pane at ${edge}`,
            );
        assert.equal(bounds.border, "0px");
        assert.equal(bounds.sidebarVisible, true, "The iframe does not cover the sidebar");
        assert.equal(bounds.overflow, false, "The embedding pane adds no scrolling area");
    };
    const jump = async (action) => {
        const popup = page.context().waitForEvent("page");
        await action();
        const tab = await popup;
        await tab.waitForURL("https://example.test/site?a=1&b=2");
        assert.equal(await tab.evaluate(() => window.opener), null);
        await tab.close();
    };
    for (const product of ["editor", "reader"]) {
        const url = await start(product, "node", project);
        await open(page, url, product === "editor");
        await website().waitFor();
        assert.equal(await page.locator(".document-kind").count(), 0);
        for (const selector of ["#nav-groups a", "main .idx a"])
            for (const [title, linked] of [
                ["Website", true],
                ["Reference", true],
                ["Guide shortcut", true],
                ["First page", true],
                ["Guide", false],
                ["Notes", false],
            ]) {
                const label = page
                    .locator(selector)
                    .filter({ hasText: new RegExp(`^${title}$`) })
                    .locator(".nav-label, .document-card-label");
                assert.equal(
                    await label.evaluate((element) =>
                        getComputedStyle(element).textDecorationLine.includes("underline"),
                    ),
                    linked,
                    `${selector}: ${title}`,
                );
            }
        const linkColor = await website()
            .locator(".nav-label")
            .evaluate((element) => getComputedStyle(element).color);
        const pageColor = await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Guide$/ })
            .locator(".nav-label")
            .evaluate((element) => getComputedStyle(element).color);
        assert.notEqual(linkColor, pageColor);
        const address = page.url();
        await jump(() => website().click({ button: "middle" }));
        await jump(() => website().click({ modifiers: ["Control"] }));
        await jump(() => website().click({ modifiers: ["Meta"] }));
        assert.equal(page.url(), address);
        await page.evaluate(() => {
            const state = globalThis.__doocConnections;
            const connection = state.items.get(state.active);
            const fetch = connection.fetch;
            connection.fetch = (input, init) => {
                if (new URL(input, location.href).pathname !== "/api/frame-policy")
                    return fetch(input, init);
                return new Promise((resolve) => {
                    window.denyFrame = () => {
                        connection.fetch = fetch;
                        resolve(Response.json({ blocked: true }));
                    };
                });
            };
        });
        let releaseFrame;
        frameReady = new Promise((resolve) => {
            releaseFrame = resolve;
        });
        await page.clock.install();
        await website().click();
        await page.locator(".document-web-frame").waitFor();
        assert.equal(await page.locator("[data-web-open]:visible").count(), 0);
        assert.equal(await confirm().count(), 0);
        await page.clock.fastForward(12_001);
        await page.getByText("This website has not loaded.", { exact: true }).waitFor();
        assert.equal(await page.locator("[data-web-open]:visible").count(), 0);
        assert.equal(await confirm().count(), 0);
        releaseFrame();
        frameReady = Promise.resolve();
        await embedded();
        if (product === "editor") assert.equal(await page.locator("#panel").isVisible(), true);
        assert.match(new URL(page.url()).pathname, /\/Website$/);
        const iconRow = website().locator("..");
        const customIcon = iconRow.locator(".doc-icon-frame img");
        assert.equal(
            await customIcon.evaluate((element) => getComputedStyle(element).visibility),
            "visible",
            "Selecting a page preserves its original SVG image",
        );
        assert.equal(await iconRow.locator(".document-kind").count(), 0);
        assert.equal(
            await page.locator(".document-web-frame").getAttribute("sandbox"),
            "allow-scripts allow-forms allow-popups",
        );
        await page.locator(".document-web-frame").dispatchEvent("error");
        await page.getByText("This website could not be loaded.", { exact: true }).waitFor();
        assert.equal(await page.locator("[data-web-open]:visible").count(), 0);
        assert.equal(await confirm().count(), 0);
        await page.evaluate(() => window.denyFrame());
        await confirm().waitFor();
        await confirm().getByRole("button", { name: "Cancel", exact: true }).click();
        assert.match(new URL(page.url()).pathname, /\/Website$/);
        await page.locator("[data-web-open]").click();
        await jump(() =>
            confirm().getByRole("button", { name: "Open externally", exact: true }).click(),
        );
        await page.locator("#site-title").click();
        await page.waitForURL((current) => current.pathname === new URL(url).pathname);
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Notes$/ })
            .click();
        await page.getByText("A local file preview.", { exact: true }).waitFor();
        await page.locator("#site-title").click();
        await page.waitForURL((current) => current.pathname === new URL(url).pathname);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator("#sidebar-toggle").click();
        await page.locator("body:not(.sidebar-closed)").waitFor();
        await website().click();
        await embedded();
        assert.match(new URL(page.url()).pathname, /\/Website$/);
        await page.reload();
        await embedded();
        await page.setViewportSize({ width: 1440, height: 1000 });
    }
    for (const mode of ["static", "network"]) {
        const result = await buildBundle(project, {
            format: "html",
            urlPreview: mode === "network" ? "network" : "embed",
        });
        const file = join(root, `links-${mode}.html`);
        writeFileSync(file, result.data);
        await page.goto(pathToFileURL(file).href);
        await website().click();
        if (mode === "static") {
            await confirm().waitFor();
            assert.equal(await page.locator(".document-web-frame").count(), 0);
            await jump(() =>
                confirm().getByRole("button", { name: "Open externally", exact: true }).click(),
            );
        } else {
            await embedded();
            assert.equal(new URL(page.url()).hash, "#/Website");
            await jump(() => website().click({ button: "middle" }));
            await page.setViewportSize({ width: 390, height: 844 });
            await embedded();
            await page.reload();
            await embedded();
        }
    }
});

browserTest(
    "Canvas and sidebar follow the active preview theme without recoloring the editor",
    async (page) => {
        await page.emulateMedia({ colorScheme: "light" });
        await open(page, urls.editor);
        const choose = async (theme) => {
            await page.locator("#sidebar-theme").click();
            await page.locator(`#theme-picker [data-value="${theme}"]`).click();
        };
        const check = async (theme, editor = "light") => {
            const colors = await page.evaluate(() => {
                const style = (selector) => getComputedStyle(document.querySelector(selector));
                return {
                    canvas: style("main").backgroundColor,
                    pane: style(".preview-pane.active").backgroundColor,
                    scheme: style("main").colorScheme,
                    sidebar: style("#sidebar").colorScheme,
                    editor: style("#panel").colorScheme,
                };
            });
            assert.equal(colors.canvas, colors.pane);
            assert.equal(colors.scheme, theme);
            assert.equal(colors.sidebar, theme);
            assert.equal(colors.editor, editor);
        };
        await choose("dark");
        await check("dark");
        await page.reload();
        await page.locator("#cm .cm-content").waitFor();
        await check("dark");
        await page.locator("#continuous-reading").click();
        assert.equal(
            await page
                .locator("#reading-layout-menu")
                .evaluate((menu) => getComputedStyle(menu).colorScheme),
            "dark",
        );
        await page.keyboard.press("Escape");
        await toggleSplitView(page);
        await page.locator("#preview-panes.split").waitFor();
        await choose("light");
        await check("light");
        await page.locator(".preview-pane:not(.active) article").first().click();
        await check("dark");
        await choose("auto");
        await check("light");
        await page.emulateMedia({ colorScheme: "dark" });
        await check("dark", "dark");
    },
);

browserTest("Mermaid diagrams keep each split pane's palette", async (page) => {
    await open(page, urls.editor);
    await toggleSplitView(page);
    const panes = page.locator("#preview-panes.split .preview-pane");
    await panes.nth(1).waitFor();
    await panes.evaluateAll((panes) => {
        panes.forEach((pane, index) => {
            pane.dataset.theme = index === 0 ? "light" : "dark";
            const diagram = document.createElement("div");
            diagram.className = "theme-test";
            diagram.dataset.mermaid = "pending";
            diagram.textContent = "graph TD\n A[First] --> B[Second]";
            pane.prepend(diagram);
        });
    });
    const diagrams = panes.locator('.theme-test[data-mermaid="ready"] svg');
    await diagrams.nth(1).waitFor();
    const inspect = () =>
        diagrams.evaluateAll((svgs) =>
            svgs.map((svg) => ({
                id: svg.id,
                fill: getComputedStyle(svg.querySelector(".node rect")).fill,
            })),
        );
    const [light, dark] = await inspect();
    assert.notEqual(light.fill, dark.fill);
    await panes.first().evaluate((pane) => {
        pane.dataset.theme = "dark";
    });
    await page.waitForFunction((id) => {
        const svg = document.querySelector('.theme-test[data-mermaid="ready"] svg');
        return (
            svg &&
            svg.id !== id &&
            document.querySelectorAll('.theme-test[data-mermaid="ready"] svg').length === 2
        );
    }, light.id);
    const [updated, unchanged] = await inspect();
    assert.equal(updated.fill, dark.fill);
    assert.deepEqual(unchanged, dark);
});

for (const width of [1440, 820, 390]) {
    browserTest(`UI consistency at ${width}px`, async (page) => {
        await page.setViewportSize({ width, height: 1000 });
        await open(page, urls.editor);
        await inject(page, "ui-consistency");
        await page.evaluate(() => window.testUiConsistency());
    });
}

for (const product of ["editor", "reader"]) {
    browserTest(`Site logo follows the sidebar theme in ${product}`, async (page) => {
        await page.emulateMedia({ colorScheme: "dark" });
        await open(page, urls[product], product === "editor");
        const picker = page.locator("#sidebar-theme");
        for (const theme of ["light", "dark"]) {
            await page.emulateMedia({ colorScheme: theme === "light" ? "dark" : "light" });
            await picker.click();
            await page.locator(`#theme-picker [data-value="${theme}"]`).click();
            await page.waitForFunction(
                (theme) => document.getElementById("sidebar").dataset.theme === theme,
                theme,
            );
            const icon = await page.locator("#site-icon-slot").evaluate((slot) => {
                const visible = [...slot.querySelectorAll("img")].filter((image) =>
                    image.checkVisibility(),
                );
                return {
                    count: visible.length,
                    theme: visible[0]?.dataset.themeVariant,
                    svg: visible[0] && atob(visible[0].src.split(",")[1]),
                    backgroundTheme: getComputedStyle(document.getElementById("sidebar"))
                        .colorScheme,
                };
            });
            assert.equal(icon.count, 1);
            assert.equal(icon.theme, theme);
            assert.equal(icon.backgroundTheme, theme);
            assert.match(icon.svg, theme === "light" ? /stroke="#1a1e23"/ : /stroke="#FFFFFF"/);
        }
    });
}

for (const product of ["editor", "reader", "static"]) {
    browserTest(`Heading hierarchy and header controls (${product})`, async (page) => {
        const project = join(root, `headings-${product}`);
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            "system:\n  default_lang: eng\n  accent_color: '#19746b'\ndocument:\n  title: Guide\n  url: guide.md\n  children:\n    - document: { title: Plain, url: plain.md }\n",
        );
        const source = join(project, "guide.md");
        const translation = "# ガイド\r\n\r\n日本語の本文。\r\n";
        if (product === "editor") {
            mkdirSync(join(project, "locales/jpn"), { recursive: true });
            writeFileSync(join(project, "locales/jpn/guide.md"), translation);
        }
        const markdown =
            "# Parent\n\nParent body.\n\n## Child\n\nChild body.\n\n### Grandchild\n\nGrandchild body.\n\n## Sibling\n\nSibling body.\n\n# Next\n\n[Jump to grandchild](#grandchild) · [次のページ](plain.md)\n\n![Pixel](pixel.png)\n\n| Color | Value |\n| --- | --- |\n| Accent | green |\n\n```js\nconst color = 1;\n```\n";
        writeFileSync(source, markdown);
        writeFileSync(
            join(project, "pixel.png"),
            Buffer.from(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=",
                "base64",
            ),
        );
        writeFileSync(join(project, "plain.md"), "Plain body.\n");
        if (product === "static") {
            const file = join(root, "headings.html");
            writeFileSync(
                file,
                (await buildBundle(project, { format: "html", download: "easy" })).data,
            );
            await open(page, pathToFileURL(file).href, false);
        } else await open(page, await start(product, "node", project), product === "editor");
        const header = page.locator(product === "editor" ? ".pane-actions" : ".page-actions");
        const article = page.locator(primaryArticle);
        const fold = (id) => article.locator(`#${id} > .section-fold`);
        await header.locator(".toc-current").waitFor();
        const downloadPage = async (toolbar, format) => {
            await toolbar.getByRole("button", { name: "Download page" }).click();
            const dialog = page.getByRole("dialog", { name: "Download document" });
            await dialog.locator(".removal-tree input").first().waitFor();
            if (await dialog.getByRole("checkbox", { name: "Guide", exact: true }).isChecked()) {
                await dialog.getByRole("checkbox", { name: "Plain", exact: true }).uncheck();
            }
            const [download] = await Promise.all([
                page.waitForEvent("download"),
                dialog.getByRole("button", { name: format, exact: true }).click(),
            ]);
            await dialog.locator("[data-format][aria-busy]").waitFor({ state: "detached" });
            await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
            return download;
        };
        if (product !== "reader") {
            const trigger = header.getByRole("button", { name: "Download page" });
            await trigger.focus();
            await page.keyboard.press("Enter");
            const dialog = page.getByRole("dialog", { name: "Download document" });
            assert.equal(
                await dialog.getByRole("checkbox", { name: "Plain", exact: true }).isChecked(),
                true,
            );
            await dialog.getByLabel("Select all").uncheck();
            for (const name of ["HTML", "dooc ZIP"]) {
                assert.equal(
                    await dialog.getByRole("button", { name, exact: true }).isDisabled(),
                    true,
                );
            }
            await page.keyboard.press("Escape");
            await dialog.waitFor({ state: "hidden" });
            assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
            const download = await downloadPage(header, "dooc ZIP");
            assert.equal(download.suggestedFilename(), "guide.zip");
            assert.equal(
                new TextDecoder().decode(
                    unzipSync(readFileSync(await download.path()))["guide.md"],
                ),
                markdown,
            );
            await page.emulateMedia({ colorScheme: "light" });
            await header.evaluate((bar) => {
                (bar.closest(".preview-pane") ?? document.documentElement).dataset.theme = "dark";
            });
            const appearance = (doc) =>
                doc.locator(primaryArticle).evaluate((el) => {
                    const value = (selector, keys) => {
                        const style = getComputedStyle(el.querySelector(selector));
                        return keys.map((key) => style.getPropertyValue(key));
                    };
                    return [
                        getComputedStyle(el).maxWidth,
                        getComputedStyle(el).fontFamily,
                        value("h1", [
                            "font-size",
                            "font-weight",
                            "border-left-color",
                            "border-left-width",
                        ]),
                        value("h2", ["margin-top", "border-bottom-width"]),
                        value("p", ["line-height", "color"]),
                        value("th", ["background-color", "padding", "font-size"]),
                        value(".codeblk", ["border-left-color", "border-left-width"]),
                        value("pre", ["font-family", "background-color"]),
                    ];
                });
            const shown = await appearance(page);
            const html = await downloadPage(header, "HTML");
            assert.equal(html.suggestedFilename(), "guide.html");
            const saved = join(root, `download-${product}.html`);
            await html.saveAs(saved);
            const copy = await page.context().newPage();
            const network = [];
            await copy.route(/^https?:/, (route) => {
                network.push(route.request().url());
                return route.abort();
            });
            await copy.goto(pathToFileURL(saved).href);
            assert.ok(
                await copy.evaluate(
                    async () => (await document.fonts.load('12px "UDEV Gothic"')).length > 0,
                ),
            );
            assert.equal(await copy.title(), "Guide");
            assert.equal(await copy.locator("h1#parent").innerText(), "Parent");
            assert.match(
                await copy.getByRole("link", { name: "次のページ" }).getAttribute("href"),
                /^#download-page-/,
            );
            assert.equal(
                await copy.locator("img").evaluate((el) => el.complete && el.naturalWidth),
                1,
            );
            assert.equal(
                await copy
                    .locator("#sidebar, #panel, #sidebar-resize, #resize, #cm, .page-download")
                    .count(),
                0,
            );
            assert.equal(await copy.locator("html").getAttribute("data-theme"), "dark");
            for (const width of [1280, 375]) {
                await copy.setViewportSize({ width, height: 860 });
                assert.deepEqual(await appearance(copy), shown);
                const space = await copy.locator("main article:visible").evaluate((el) => {
                    const rect = el.getBoundingClientRect();
                    return {
                        left: rect.left,
                        right: document.documentElement.clientWidth - rect.right,
                        width: rect.width,
                        overflow: document.documentElement.scrollWidth - innerWidth,
                    };
                });
                assert.ok(
                    Math.abs(space.left - space.right) <= 1 &&
                        space.width > 300 &&
                        space.overflow <= 1,
                    JSON.stringify(space),
                );
            }
            assert.deepEqual(network, []);
            await copy.close();
        }
        for (const width of [1440, 820, 390, 320, 740]) {
            await page.setViewportSize({ width, height: width === 740 ? 390 : 844 });
            if (!(await page.locator("body.sidebar-closed").count()))
                await page.locator("#sidebar-toggle").click();
            const sidebar = await page.locator("#sidebar").evaluate((element) => ({
                top: element.getBoundingClientRect().top,
                bottom: element.getBoundingClientRect().bottom,
                height: innerHeight,
                overflow: element.scrollHeight - element.clientHeight,
                pageOverflow: document.documentElement.scrollHeight - innerHeight,
            }));
            assert.equal(sidebar.top, 0);
            assert.equal(sidebar.bottom, sidebar.height);
            assert.equal(sidebar.overflow, 0, "The sidebar frame must not scroll");
            assert.equal(sidebar.pageOverflow, 0, "Only the document and navigation tree scroll");
            await header.evaluate((element) => {
                element.parentElement.scrollTop = 300;
            });
            await page.evaluate(() => new Promise(requestAnimationFrame));
            assert.equal(
                await header.evaluate((element) =>
                    Math.round(
                        element.getBoundingClientRect().top -
                            element.parentElement.getBoundingClientRect().top,
                    ),
                ),
                product === "editor" ? 2 : 0,
                "The section picker stays at the top of its pane",
            );
            assert.equal(
                await header.evaluate((element) => {
                    const rect = element.getBoundingClientRect();
                    return [...element.querySelectorAll(".resource-download, .toc-current, .pbtn")]
                        .filter((control) => control.getClientRects().length)
                        .every((control) => {
                            const box = control.getBoundingClientRect();
                            return (
                                box.top >= rect.top &&
                                box.bottom <= rect.bottom + 1 &&
                                box.left >= rect.left &&
                                box.right <= rect.right + 1
                            );
                        });
                }),
                true,
                `Header controls share one row at ${width}px`,
            );
            await header.locator(".toc-current").click();
            await header.locator(".toc-options:popover-open").waitFor();
            await page.keyboard.press("End");
            assert.equal(await page.locator(":focus").getAttribute("data-toc-target"), "next");
            await page.keyboard.press("Escape");
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        if (await page.locator("body.sidebar-closed").count()) {
            await page.locator("#sidebar-toggle").press("Enter");
            await page.waitForFunction(() => !document.body.classList.contains("sidebar-closed"));
        }
        assert.deepEqual(
            await article.evaluate((element) =>
                ["next", "sibling", "grandchild"].map((id) => {
                    const style = getComputedStyle(element.querySelector(`#${id}`));
                    return [style.marginTop, style.borderLeftWidth];
                }),
            ),
            [
                ["40px", "3px"],
                ["32px", "0px"],
                ["24px", "0px"],
            ],
        );
        await fold("child").click();
        assert.equal(await article.locator("#grandchild").isVisible(), false);
        assert.equal(await article.locator("#sibling").isVisible(), true);
        await fold("parent").click();
        assert.equal(await article.locator("#sibling").isVisible(), false);
        assert.equal(await article.locator("#next").isVisible(), true);
        await fold("parent").click();
        assert.equal(await article.locator("#grandchild").isVisible(), false);
        assert.equal(await article.locator("#sibling").isVisible(), true);
        await fold("parent").click();
        await header.locator(".toc-current").click();
        await header.locator('[data-toc-target="grandchild"]').click();
        assert.equal(await fold("parent").getAttribute("aria-expanded"), "true");
        assert.equal(await fold("child").getAttribute("aria-expanded"), "true");
        assert.equal(await article.locator("#grandchild").isVisible(), true);
        await fold("parent").click();
        await article.getByRole("link", { name: "Jump to grandchild" }).click();
        await article.locator("#grandchild").waitFor();
        if (product === "editor") {
            const line = page.locator("#cm .cm-line").filter({ hasText: /^# Parent$/ });
            await line.locator(".cm-inline-fold").click();
            assert.equal(
                await page
                    .locator("#cm .cm-line")
                    .filter({ hasText: /^## Child$/ })
                    .count(),
                0,
            );
            assert.equal(
                await page
                    .locator("#cm .cm-line")
                    .filter({ hasText: /^## Sibling$/ })
                    .count(),
                0,
            );
            assert.equal(
                await page
                    .locator("#cm .cm-line")
                    .filter({ hasText: /^# Next$/ })
                    .count(),
                1,
            );
            await line.locator(".cm-inline-fold").click();
            await page
                .locator("#cm .cm-line")
                .filter({ hasText: /^### Grandchild$/ })
                .waitFor();
            await fold("parent").click();
            const editor = page.locator("#cm .cm-content");
            await editor.focus();
            await page.keyboard.press("Control+Home");
            await page.keyboard.press("ArrowDown");
            await page.keyboard.press("ArrowDown");
            await page.keyboard.insertText("Updated ");
            await page.waitForFunction(() =>
                document
                    .querySelector("main article")
                    ?.textContent.includes("Updated Parent body."),
            );
            assert.equal(await fold("parent").getAttribute("aria-expanded"), "false");
            assert.equal(
                await article.getByText("Updated Parent body.", { exact: true }).isVisible(),
                false,
            );
            await page.keyboard.press("Control+End");
            await page.keyboard.insertText("\n## Added\n\nAdded body.\n");
            await header.locator('[data-toc-target="added"]').waitFor({ state: "attached" });
            assert.equal(await header.locator(".page-controls").count(), 1);
            await page.keyboard.press("Control+s");
            await page.waitForFunction(
                () => document.getElementById("save").dataset.state === "saved",
            );
            await toggleSplitView(page);
            await page.waitForFunction(
                () => document.querySelectorAll(".pane-actions .page-controls").length === 2,
            );
            assert.equal(await page.locator(".pane-actions .toc-current").count(), 2);
            const panes = page.locator(".preview-pane");
            assert.equal(
                await panes.nth(0).locator("#parent .section-fold").getAttribute("aria-expanded"),
                "false",
            );
            assert.equal(
                await panes.nth(1).locator("#parent .section-fold").getAttribute("aria-expanded"),
                "true",
            );
            await toggleSplitView(page);
        } else assert.equal(readFileSync(source, "utf8"), markdown);
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Plain$/ })
            .click();
        await article.getByText("Plain body.", { exact: true }).waitFor();
        assert.equal(await header.locator(".toc-current").count(), 0);
        assert.equal(await header.locator(".page-download").count(), product === "reader" ? 0 : 1);
        if (product !== "reader") {
            const html = await downloadPage(header, "HTML");
            assert.equal(html.suggestedFilename(), "plain.html");
            assert.match(readFileSync(await html.path(), "utf8"), /<p>Plain body\.<\/p>/);
        }
        await page.locator("#site-title").click();
        await header.locator(".toc-current").waitFor();
        assert.equal(await header.locator(".page-controls").count(), 1);
        assert.equal(await header.locator(".page-download").count(), product === "reader" ? 0 : 1);
        if (product === "editor") {
            const localized = new URL(page.url());
            localized.searchParams.set("lang", "jpn");
            await page.goto(localized.href);
            await article.getByText("日本語の本文。", { exact: true }).waitFor();
            const zip = await downloadPage(header, "dooc ZIP");
            assert.equal(
                new TextDecoder().decode(unzipSync(readFileSync(await zip.path()))["guide.md"]),
                translation,
            );
            const html = await downloadPage(header, "HTML");
            assert.match(readFileSync(await html.path(), "utf8"), /<p>日本語の本文。<\/p>/);
        }
    });
}

for (const [file, name] of [
    ["line-wrapping", "testLineWrapping"],
    ["nav-create", "testNavCreate"],
]) {
    browserTest(name, async (page) => {
        await open(page, urls.editor);
        await inject(page, file);
        await page.evaluate((name) => window[name](), name);
    });
}

browserTest("testNavRename", async (page) => {
    const project = join(root, "sidebar-rename");
    mkdirSync(project);
    const manifest = join(project, "dooc.yaml");
    writeFileSync(
        manifest,
        "document:\n  title: Home\n  url: home.md\n  children:\n    - document: {title: Guide, url: guide.md, children: [{document: {title: Notes, url: notes.md}}]}\n",
    );
    writeFileSync(join(project, "home.md"), "Home page.\n");
    writeFileSync(join(project, "guide.md"), "Guide body.\n");
    writeFileSync(join(project, "notes.md"), "Notes.\n");
    const url = await start("editor", "node", project);
    await open(page, new URL("guide", url).href);
    await inject(page, "nav-rename");
    await page.evaluate(() => window.testNavRename());
    assert.equal(
        parse(readFileSync(manifest, "utf8")).document.children[0].document.title,
        "Guide",
    );
    assert.match(readFileSync(join(project, "guide.md"), "utf8"), /^Guide body\.$/m);
});

for (const check of [testDocumentVersionLayout, testDocumentVersionDrafts]) {
    browserTest(check.name, async (page) => {
        await open(page, urls.editor);
        await check(page);
    });
}

browserTest("Sidebar Markdown imports, insertion previews and inline editor links", (page) =>
    testSidebarMarkdown(page, root, start, open),
);

browserTest("Sidebar Markdown opens a device file in a browser workspace", (page) =>
    testWebSidebarMarkdown(page, urls.web),
);

browserTest(
    "Inline Markdown editing stays stable during newlines, autosave and file reloads",
    async (page) => {
        const project = join(root, "inline-markdown");
        mkdirSync(project);
        writeFileSync(join(project, "dooc.yaml"), "document: {title: Home, url: home.md}\n");
        writeFileSync(join(project, "home.md"), "![](part.md)\n\n![](part.md)\n");
        const file = join(project, "part.md");
        const original = "# Embedded title\n\nFirst paragraph.";
        writeFileSync(file, original);
        await open(page, await start("editor", "node", project));
        await page
            .locator('.cm-textfile-controls[data-file="part.md"] .cm-inline-fold')
            .first()
            .click();
        const widgets = page.locator('.cm-textfile[data-file="part.md"]');
        const editor = widgets.first().locator(".cm-content");
        const previews = page.locator('main dooc-file-view[data-file="part.md"]');
        const heading = previews.first().getByRole("heading", { name: "Embedded title" });
        await editor.focus();
        await page.keyboard.press("Control+End");
        const firstLine = await editor.locator(".cm-line").first().elementHandle();
        const firstHeading = await heading.elementHandle();
        await widgets
            .first()
            .locator(".cm-textfile-status")
            .evaluate((status) => {
                new MutationObserver(() => {
                    if (!status.hidden) status.dataset.shownAfterLoad = "true";
                }).observe(status, { attributes: true, attributeFilter: ["hidden"] });
            });
        await page.keyboard.press("Enter");
        await page.keyboard.press("Enter");
        await page.waitForFunction(async (expected) => {
            const viewers = document.querySelectorAll(
                'main dooc-file-view[data-file="part.md"] > dooc-viewer-markdown',
            );
            return (
                viewers.length === 2 &&
                (await Promise.all([...viewers].map((viewer) => viewer.file.text()))).every(
                    (raw) => raw === expected,
                )
            );
        }, `${original}\n\n`);
        assert(await heading.evaluate((node, before) => node === before, firstHeading));
        const line = "Another paragraph.";
        await page.keyboard.insertText(line);
        await previews.last().getByText(line, { exact: true }).waitFor();
        await widgets.last().locator(".cm-line").filter({ hasText: line }).waitFor();
        await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
        assert.equal(readFileSync(file, "utf8"), `${original}\n\n${line}`);
        assert(await editor.evaluate((node) => document.activeElement === node));
        assert(
            await editor
                .locator(".cm-line")
                .first()
                .evaluate((node, before) => node === before, firstLine),
        );
        writeFileSync(file, `${original}\n\nAn external edit.\n`);
        await previews.last().getByText("An external edit.", { exact: true }).waitFor();
        await editor.locator(".cm-line").filter({ hasText: "An external edit." }).waitFor();
        assert.equal(await widgets.first().locator("[data-shown-after-load]").count(), 0);

        await page.locator("#gear > button").click();
        await page.locator("#opt-autosave").uncheck();
        await editor.press("Control+End");
        await page.keyboard.insertText("Manual inline edit.");
        await page.locator('#save[data-state="pending"]').click();
        await page.locator('#save[data-state="saved"]').waitFor();
        assert.equal(
            readFileSync(file, "utf8"),
            `${original}\n\nAn external edit.\nManual inline edit.`,
        );
    },
);

browserTest("Page menu creates subformat boards from real workspace metadata", async (page) => {
    const project = join(root, "add-subformat-pages");
    mkdirSync(project);
    writeFileSync(
        join(project, "dooc.yaml"),
        "document:\n  title: Home\n  url: home.md\n  children:\n    - document: { title: Parent, url: parent.md }\njson_subformats:\n  - { ext: issue, format: json, schema: record.schema.json }\n  - { ext: release, format: json, schema: record.schema.json }\n",
    );
    writeFileSync(join(project, "home.md"), "Home content.\n");
    writeFileSync(join(project, "parent.md"), "Parent content.\n");
    writeFileSync(
        join(project, "record.schema.json"),
        JSON.stringify({ type: "object", properties: { name: { type: "string" } } }),
    );
    for (const ext of ["issue", "release"])
        writeFileSync(join(project, `first.${ext}`), JSON.stringify({ name: `${ext} record` }));
    await open(page, await start("editor", "node", project));
    const rootAdd = page.locator("#nav-docs > .nav-placeholder .nav-create");
    const type = page.locator('#nav-page-menu [data-page-type="subformat"]');
    const choices = page.locator("#nav-subformat-menu button[data-page]");
    await page.locator("#sidebar-toggle").click();
    await waitForCollapsedSidebar(page);
    await rootAdd.click();
    assert.equal(await page.locator("body.sidebar-closed").count(), 1);
    assert.equal(await type.isEnabled(), true);
    await type.click();
    assert.deepEqual(await choices.allTextContents(), ["issue", "release"]);
    await choices.filter({ hasText: /^issue$/ }).click();
    await page.locator('[data-subformat-page="issue"]').waitFor();
    assert.match(await page.locator("main").innerText(), /issue record/);
    assert.match(readFileSync(join(project, "dooc.yaml"), "utf8"), /subformat: issue/);
    assert.equal(await page.locator("#nav-groups a.cur").innerText(), "issue");
    await rootAdd.click();
    await type.click();
    assert.deepEqual(await choices.filter({ hasText: /^issue/ }).allTextContents(), [
        "issue · Already added",
    ]);
    assert.equal(await choices.filter({ hasText: /^issue/ }).isDisabled(), true);
    assert.equal(await choices.filter({ hasText: /^release$/ }).isEnabled(), true);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.locator("#sidebar-toggle").click();
    await page.locator('#sidebar-toggle[aria-expanded="true"]').waitFor();
    const parent = page
        .locator("#nav-docs .nav-row")
        .filter({ has: page.getByRole("link", { name: "Parent", exact: true }) });
    await parent.hover();
    await parent.locator(".new").click();
    await type.click();
    await choices.filter({ hasText: /^release$/ }).click();
    await page.locator('[data-subformat-page="release"]').waitFor();
    assert.match(await page.locator("main").innerText(), /release record/);
    assert.equal(
        await parent
            .locator("..")
            .locator("a")
            .filter({ hasText: /^release$/ })
            .count(),
        1,
    );
    await page.locator('#sidebar-toggle[aria-expanded="true"]').click();
    for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await waitForCollapsedSidebar(page);
        await rootAdd.click();
        assert.equal(await page.locator("body.sidebar-closed").count(), 1);
        await type.click();
        assert.equal(await page.locator("#nav-subformat-menu:popover-open").count(), 1);
        const bounds = await page.locator("#nav-subformat-menu").boundingBox();
        assert(
            bounds &&
                bounds.x >= 8 &&
                bounds.x + bounds.width <= width - 8 &&
                bounds.y >= 8 &&
                bounds.y + bounds.height <= 892,
        );
        assert.equal(await choices.count(), 2);
        assert.equal(await page.locator("#nav-subformat-menu button:disabled").count(), 2);
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await rootAdd.press("Enter");
        await page.getByRole("menuitem", { name: "Markdown", exact: true }).click();
        await page.getByRole("menuitem", { name: "New", exact: true }).click();
        await page.locator('.nav-new input[name="title"]').waitFor({ state: "visible" });
        assert.equal(await page.locator("body.sidebar-closed").count(), 0);
        await page.locator(".nav-new-cancel").click();
    }
    assert.equal(existsSync(join(project, "issue.md")), false);
    assert.equal(existsSync(join(project, "release.md")), false);
});

browserTest(
    "Document versions stay stable during autosave and update after a commit",
    async (page) => {
        const project = join(root, "version-refresh");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            "version: { major: 1, minor: git, patch: git }\ndocument: { title: Guide, url: guide.md }\n",
        );
        const source = join(project, "guide.md");
        writeFileSync(source, "# Guide\n\nFirst version.\n");
        const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
        git("init", "-b", "main");
        git("config", "user.name", "Test");
        git("config", "user.email", "test@example.com");
        git("add", ".");
        git("commit", "-m", "First version");
        writeFileSync(source, "# Guide\n\nSecond version.\n");
        git("add", ".");
        git("commit", "-m", "Second version");
        await open(page, await start("editor", "node", project));
        await page.waitForFunction(() => {
            const select = document.getElementById("document-version-select");
            return select?.value === "1.0.1" && !select.disabled;
        });
        await page.evaluate(() => {
            const select = document.getElementById("document-version-select");
            const connection = __doocConnections.items.get(__doocConnections.active);
            const original = connection.client.request;
            const probe = {
                options: [...select.options],
                hold: true,
                requests: 0,
                completed: 0,
                mutations: 0,
            };
            window.versionRefreshProbe = probe;
            const observer = new MutationObserver((records) => (probe.mutations += records.length));
            observer.observe(select, {
                childList: true,
                attributes: true,
                attributeFilter: ["disabled"],
            });
            connection.client.request = async (...args) => {
                const listing = args[0] === "versions" && args[1]?.action === "list";
                if (listing || args[0] === "hello") probe.requests++;
                const data = await original(...args);
                if (listing) {
                    if (probe.hold)
                        await new Promise((resolve) => {
                            probe.release = resolve;
                        });
                    probe.completed++;
                }
                return data;
            };
        });
        await page.locator("#cm .cm-content").focus();
        await page.keyboard.press("Control+End");
        await page.keyboard.insertText("\nAutosaved paragraph.\n");
        await page.waitForFunction(() => !!window.versionRefreshProbe.release);
        assert.equal(
            await page.locator("#document-version-select").isEnabled(),
            true,
            "Background checks must keep the current version usable",
        );
        await page.evaluate(() => {
            window.versionRefreshProbe.hold = false;
            window.versionRefreshProbe.release();
        });
        await page.waitForFunction(() => window.versionRefreshProbe.completed > 0);
        assert.equal(
            await page.evaluate(() => {
                const select = document.getElementById("document-version-select");
                const probe = window.versionRefreshProbe;
                return (
                    probe.mutations === 0 &&
                    probe.options.every((option, index) => select.options[index] === option)
                );
            }),
            true,
            "Unchanged versions must preserve their options without disabling or replacing them",
        );
        assert.equal(
            await page.evaluate(() => {
                const probe = window.versionRefreshProbe;
                const before = probe.requests;
                for (let i = 0; i < 3; i++)
                    document.dispatchEvent(new Event("dooc:document-changed"));
                return probe.requests === before;
            }),
            true,
        );
        assert.match(readFileSync(source, "utf8"), /Autosaved paragraph/);
        git("add", ".");
        git("commit", "-m", "Commit the saved paragraph");
        await page.waitForFunction(
            () => document.getElementById("document-version-select")?.value === "1.0.2",
        );
    },
);

browserTest("Working branch versions show a single plus from the first checkout", async (page) => {
    const project = join(root, "working-version");
    mkdirSync(project);
    const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
    git("init", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    writeFileSync(
        join(project, "dooc.yaml"),
        "version: { major: 0, minor: 4, patch: git }\ndocument: { title: Guide, url: guide.md }\n",
    );
    const commit = (text) => {
        writeFileSync(join(project, "guide.md"), text);
        git("add", ".");
        git("commit", "-m", text);
    };
    commit("First version");
    commit("Published");
    git("switch", "-c", "alice");
    const url = await start("editor", "node", project);
    const check = async () => {
        await open(page, url);
        await page.waitForFunction(
            () => document.querySelector("#document-versions input")?.value === "0.4.1+",
        );
        const select = page.locator("#document-version-select");
        assert.equal(await select.inputValue(), "0.4.1");
        assert.equal(await select.isDisabled(), true);
        assert.equal(await page.locator(".version-select > .version-status").innerText(), "");
    };
    await check();
    commit("Work in progress");
    await check();
});

for (const latest of [false, true]) {
    browserTest(`Reader versions (${latest ? "latest" : "all"})`, async (page) => {
        await open(page, latest ? urls.latest : urls.reader, false);
        await testDocumentVersionReader(page, latest);
    });
}

for (const product of ["editor", "reader"]) {
    browserTest(`Section versions (${product})`, async (page) => {
        const project = join(root, `section-${product}`);
        mkdirSync(join(project, "child"), { recursive: true });
        writeFileSync(
            join(project, "dooc.yaml"),
            "version: { major: 1, minor: 0, patch: 0 }\ndocument:\n  title: Parent\n  url: parent.md\n  children:\n    - document: { url: child/dooc.yaml }\n",
        );
        writeFileSync(join(project, "parent.md"), "Parent content.\n");
        writeFileSync(
            join(project, "child/dooc.yaml"),
            "version: { major: 4, minor: 0, patch: git }\ndocument:\n  title: Child\n  url: guide.md\n  children:\n    - document: { title: Detail, url: detail.md }\n",
        );
        writeFileSync(join(project, "child/guide.md"), "Old child content.\n");
        writeFileSync(join(project, "child/detail.md"), "Old child detail.\n");
        const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
        git("init", "-b", "main");
        git("config", "user.name", "Test");
        git("config", "user.email", "test@example.com");
        git("add", ".");
        git("commit", "-m", "Initial");
        writeFileSync(join(project, "child/guide.md"), "New child content.\n");
        writeFileSync(join(project, "child/detail.md"), "New child detail.\n");
        git("add", ".");
        git("commit", "-m", "Update child");
        const url = await start(
            product,
            "node",
            project,
            product === "reader" ? ["--versions", "*"] : [],
        );
        await open(page, url, product === "editor");
        await page.waitForFunction(
            () => document.querySelector("#document-version-select")?.value === "1.0.0",
        );
        await page.locator("#nav-docs").getByRole("link", { name: "Child", exact: true }).click();
        await page.waitForFunction(
            () => document.querySelector("#document-version-select")?.value === "4.0.1",
        );
        if (product === "editor") await testDocumentVersionDrafts(page);
        else {
            await testDocumentVersionReader(page, false);
            assert.equal(new URL(page.url()).searchParams.get("manifest"), "child/dooc.yaml");
            await page.reload();
            await page.locator("main article").filter({ hasText: "Old child detail." }).waitFor();
        }
    });
}

for (const [file, names] of [
    ["code-editing", ["testCodeEditing"]],
    ["subformat-form", ["testSubformatForm", "testReferencedEnumForm", "testSubformatDatePicker"]],
    ["subformat-cards", ["testSubformatCards"]],
    ["subformat-embeds", ["testSubformatEmbeds", "testSubformatEmbedEditor"]],
    ["format-gallery", ["testFormatGallery"]],
    ["link-preview", ["testLinkPreviews", "testOfflineLinkPreviews"]],
    ["schema-builder", ["testSchemaBuilder", "testSchemaDraftSaving", "testSchemaParameters"]],
    ["nav-update", ["testNavUpdate"]],
    ["ux-state", ["testFilesFocusAndLanguage", "testSearchRefreshAndTheme", "testGitLiveRefresh"]],
    ["plugin-editing", ["testPluginEditing"]],
    ["resource-download", ["testResourceDownloads", "testDownloadBlock", "testResourceExpand"]],
    ["view-loading", ["testViewLoading"]],
]) {
    for (const name of names) {
        browserTest(name, async (page) => {
            await blank(page, file === "subformat-cards" ? "reader" : "editor");
            if (file === "link-preview")
                await page.route("https://preview.example/**", (route) =>
                    route.fulfill({ contentType: "text/html", body: "<h1>External page</h1>" }),
                );
            await inject(page, file);
            await page.evaluate((name) => window[name](), name);
        });
    }
}

browserTest("A copied record link opens the record inside standalone HTML", async (page) => {
    const project = join(root, "record-links");
    mkdirSync(join(project, "records"), { recursive: true });
    writeFileSync(
        join(project, "dooc.yaml"),
        "docs: [{subformat: issue, title: Issues}]\nsubformats: [{ext: issue, format: json, schema: issue.schema.json}]\n",
    );
    writeFileSync(
        join(project, "issue.schema.json"),
        '{"type":"object","properties":{"name":{"type":"string"}}}',
    );
    const file = "records/Release 50%.issue";
    writeFileSync(join(project, file), '{"name":"Release review"}');
    const publication = join(root, "record-links.html");
    writeFileSync(publication, (await buildBundle(project, { format: "html" })).data);
    await page.addInitScript(() =>
        Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }),
    );
    await page.goto(pathToFileURL(publication).href);
    const boardLink = await page
        .locator("#nav-groups a")
        .filter({ hasText: /^Issues$/ })
        .getAttribute("href");
    await page.goto(new URL(boardLink, page.url()).href);
    await page.locator(".subformat-card-copy:visible").first().click();
    const copied = await page.locator("dialog .subformat-copy-value").inputValue();
    assert.equal(
        copied,
        `${pathToFileURL(publication).href}#/_files/file/${encodeURIComponent(file)}`,
    );
    const linked = await page.context().newPage();
    await linked.goto(copied);
    await linked.locator(".res-file-page h1").filter({ hasText: file }).waitFor();
    assert.match(await linked.locator(".res-preview").innerText(), /Release review/);
});

for (const width of [1440, 390]) {
    browserTest(`Subformat embed layout at ${width}px`, async (page) => {
        await page.setViewportSize({ width, height: 1000 });
        await blank(page, "reader");
        await inject(page, "subformat-embeds");
        await page.evaluate(() => window.testSubformatEmbedLayout());
    });
}

for (const mode of ["editor", "reader"]) {
    browserTest(`Subformat list copies an openable record URL in the ${mode}`, async (page) => {
        await open(page, urls[mode], mode === "editor");
        const route = await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Tasks$/ })
            .getAttribute("href");
        await page.goto(new URL(route, page.url()).href);
        if (mode === "reader") await page.setViewportSize({ width: 390, height: 844 });
        const board = page.locator('[data-subformat-page="task"]:visible').last();
        await board.locator('[data-subformat-setting="view"]').click();
        await board.locator('[data-setting-value="list"]:visible').click();
        const table = board.locator(".subformat-list-table");
        const row = table.locator("tbody[data-record-file]").first();
        const file = await row.getAttribute("data-record-file");
        assert.equal(await table.locator("thead").count(), 1);
        assert.equal(
            await table.locator("thead th").count(),
            await row.locator("tr:first-child > *").count(),
        );
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
            origin: new URL(page.url()).origin,
        });
        await row.getByRole("button", { name: "Copy link" }).click();
        await row.locator("[data-copied]").waitFor();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert.equal(
            new URL(copied).pathname,
            new URL(`_files/file/${encodeURIComponent(file)}`, urls[mode]).pathname,
        );
        const linked = await page.context().newPage();
        await linked.goto(copied);
        await linked.locator(".res-file-page h1").filter({ hasText: file }).first().waitFor();
    });

    browserTest(`Subformat schema page in ${mode}`, async (page) => {
        await open(page, urls[mode], mode === "editor");
        const board = await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Tasks$/ })
            .getAttribute("href");
        assert(board, "The task board has a navigation URL");
        await page.goto(new URL(board, page.url()).href);
        const title = page.locator(
            mode === "editor" ? "[data-subformat-trigger]" : ".subformat-schema-link",
        );
        await title.waitFor();
        assert.equal(await title.textContent(), "task");
        assert.equal(await title.locator("img.doc-icon, svg.nav-icon").count(), 1);
        assert.deepEqual(
            await page.locator("main h1:not(.reading-neighbors *):visible").allTextContents(),
            [],
        );
        if (mode === "editor") {
            assert.equal(await page.locator(".subformat-schema-link").count(), 0);
            await title.click();
            await page.getByRole("menuitemradio", { name: "task", exact: true }).waitFor();
            await page.getByRole("menuitem", { name: "Edit: task", exact: true }).click();
            await page.waitForSelector("#file-editor .schema-builder");
            assert.match(
                await page.locator(".file-editor-title").textContent(),
                /task\.schema\.json/,
            );
            await page.goto(new URL("_files/schema/task", urls[mode]).href);
        } else {
            assert.equal(await page.locator("[data-subformat-trigger]:visible").count(), 0);
            assert(
                await page.locator(".subformat-schema-link").evaluate((link) => {
                    const schema = link.getBoundingClientRect();
                    const toolbar = link.closest(".resource-toolbar").getBoundingClientRect();
                    return (
                        Math.abs(schema.left - toolbar.left) < 1 && schema.bottom <= toolbar.bottom
                    );
                }),
                "Board actions start at the left of their toolbar",
            );
            await title.click();
        }
        await page.locator(".json-schema").waitFor();
        assert(
            page.url().includes("/_files/schema/task"),
            "The URL identifies the type, not its file",
        );
        await page.reload();
        await page.locator(".json-schema").waitFor();
        assert.equal(await page.locator(".json-schema-page .err").count(), 0);
        assert.match(
            await page.locator(".json-schema summary").filter({ hasText: /^id\b/ }).textContent(),
            /string.*Required/,
        );
        const review = page.locator(".json-schema summary").filter({ hasText: /^review\b/ });
        await review.focus();
        await page.keyboard.press("Enter");
        assert(
            await review.evaluate((summary) => summary.parentElement.open),
            "Nested fields expand with the keyboard",
        );
        const reference = page.locator(".json-schema summary").filter({ hasText: /^project\b/ });
        await reference.click();
        const definition = reference
            .locator("..")
            .locator("summary")
            .filter({ hasText: /^\$ref\b/ });
        await definition.click();
        assert.match(await definition.locator("..").textContent(), /Project-relative path/);
        for (const width of [1440, 820, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            assert(
                await page
                    .locator(".json-schema-page")
                    .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
                `The schema fits at ${width}px`,
            );
        }
        if (mode === "editor") {
            await page.setViewportSize({ width: 1440, height: 1000 });
            await page.locator(".json-schema-page [data-resource-source]").click();
            await page.waitForSelector("#file-editor .schema-builder");
            await page.locator(".file-editor-heading .schema-mode-switch").click();
            await page.waitForSelector("#file-editor .cm-content");
            assert.equal(
                await page.locator("#validate, .cm-textfile-validate, #save:visible").count(),
                0,
            );
            assert.match(
                await page.locator(".file-editor-title").textContent(),
                /task\.schema\.json/,
            );
        }
    });
}

browserTest(
    "Collapsed display controls open horizontally on hover and keyboard focus",
    async (page) => {
        for (const mode of ["editor", "reader"]) {
            await open(page, urls[mode], mode === "editor");
            const toggle = page.locator("#sidebar-toggle");
            if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
            await waitForCollapsedSidebar(page);
            const display = page.locator("#sidebar-display");
            const waitForStrip = (open) =>
                page.waitForFunction((open) => {
                    const row = document.getElementById("sidebar-display");
                    const end = row.getBoundingClientRect().right;
                    const controls = [...row.querySelectorAll(".pbtn")];
                    const shown = controls.filter(
                        (control) => control.getBoundingClientRect().right <= end,
                    );
                    return shown.length === (open ? controls.length : 1);
                }, open);
            await waitForStrip(false);
            const first = display.locator(".pbtn").first();
            const box = await first.boundingBox();
            const card = await display.boundingBox();
            const rail = await page.locator("#sidebar-content").boundingBox();
            const icon = await first.locator("svg").boundingBox();
            assert.equal(card.width, card.height);
            assert.equal(card.x + card.width / 2, rail.x + rail.width / 2);
            assert.equal(icon.x + icon.width / 2, card.x + card.width / 2);
            assert.equal(icon.y + icon.height / 2, card.y + card.height / 2);
            const tree = page.locator("#nav-docs");
            const before = await tree.boundingBox();
            await first.hover();
            await waitForStrip(true);
            assert.deepEqual(await first.boundingBox(), box);
            assert.deepEqual(await tree.boundingBox(), before);
            const layout = display.locator("#continuous-reading");
            await layout.hover();
            const last = await layout.boundingBox();
            assert(last.x > box.x && last.y === box.y);
            const tip = await page.locator("#sidebar-tooltip").boundingBox();
            assert(tip.y + tip.height <= box.y || tip.y >= box.y + box.height);
            await layout.click();
            await page.locator("#reading-layout-menu").waitFor();
            await page.mouse.move(480, 80);
            await waitForStrip(true);
            await page.keyboard.press("Escape");
            await page.locator("#reading-layout-menu").waitFor({ state: "hidden" });
            assert(await layout.evaluate((element) => element === document.activeElement));
            await toggle.focus();
            await waitForStrip(false);
            await first.focus();
            await page.keyboard.press("Tab");
            await waitForStrip(true);
            assert(
                await display
                    .locator(".pbtn:nth-child(2)")
                    .evaluate((element) => element === document.activeElement),
            );
            assert.equal(await toggle.getAttribute("aria-expanded"), "false");
        }
    },
);

browserTest("Sidebar collapse limits motion and canvas resizing in a long tree", async (page) => {
    await open(page, urls.editor);
    await inject(page, "sidebar-collapse");
    await page.evaluate(() => window.testLongSidebar());
});

browserTest("Sidebar collapse", async (page) => {
    await open(page, urls.reader, false);
    await inject(page, "sidebar-collapse");
    await page.evaluate(() => window.testSidebarCollapse());
    await page.evaluate(() => window.testSidebarMotion());
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.testSidebarMotion());
});

browserTest(
    "Collapsed sidebar titles stay hidden during touch gestures",
    async (page) => {
        const session = await page.context().newCDPSession(page);
        const touch = (type, points = []) =>
            session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
        for (const mode of ["reader", "editor"]) {
            await open(page, urls[mode], mode === "editor");
            const row = page.locator("#nav-docs .nav-row").first();
            const box = await row.boundingBox();
            const point = { x: 26, y: box.y + box.height / 2 };
            const tip = page.getByRole("tooltip");
            const url = page.url();
            await touch("touchStart", [point]);
            await touch("touchMove", [{ x: point.x, y: point.y + 40 }]);
            assert.equal(await tip.isVisible(), false, "A swipe keeps the title hidden");
            await touch("touchEnd");
            await page.touchscreen.tap(point.x, point.y);
            await page.waitForSelector("body:not(.sidebar-closed)");
            assert.equal(page.url(), url, "A short tap still opens the sidebar");
            await page.locator("#sidebar-toggle").tap();
            await page.waitForSelector("body.sidebar-closed");
            await touch("touchStart", [point]);
            await page.waitForTimeout(450);
            assert.equal(await tip.isVisible(), false, "A stationary touch keeps the title hidden");
            await touch("touchEnd");
            assert.equal(await tip.isVisible(), false);
        }
        await session.detach();
    },
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
);

browserTest("Sidebar progress preserves velocity and measures each title once", async (page) => {
    await open(page, urls.reader, false);
    await inject(page, "nav-loading");
    await page.evaluate(() => window.testNavLoading());
    await page.evaluate(() => {
        const root = document.getElementById("site-title");
        root.classList.remove("cur");
        const link = document.querySelector("#nav-groups .nav-row > a");
        link.classList.add("cur");
        const label = link.querySelector(".nav-label");
        label.style.maxWidth = "64px";
        label.textContent = "A long navigation title clipped to the available width";
    });
    await page.evaluate(() => window.testNavLoading());
});

browserTest("Sidebar stays responsive while document content loads", async (page) => {
    const project = join(root, "sidebar-loading");
    mkdirSync(project);
    writeFileSync(
        join(project, "dooc.yaml"),
        "document:\n  title: Navigation\n  url: home.md\n  children:\n    - document:\n        title: Slow\n        url: slow.md\n        children:\n          - document: { title: Nested, url: nested.md }\n    - document: { title: Fast, url: fast.md }\n",
    );
    for (const name of ["home", "slow", "nested", "fast"])
        writeFileSync(join(project, `${name}.md`), `${name} document content.\n`);
    for (const product of ["editor", "reader"]) {
        const ui = Promise.withResolvers();
        if (product === "reader")
            await page.route(
                "**/assets/ui.js",
                async (route) => {
                    await ui.promise;
                    await route.continue();
                },
                { times: 1 },
            );
        await page.goto(await start(product, "node", project));
        await page.getByText("home document content.", { exact: true }).last().waitFor();
        // The editor takes over link clicks once its client has started.
        if (product === "editor") await page.locator("#cm .cm-content").waitFor();
        await page.evaluate(() => {
            window.retainedSidebar = document.getElementById("sidebar");
            const state = globalThis.__doocConnections;
            const connection = state.items.get(state.active);
            const fetch = connection.fetch;
            connection.fetch = async (...args) => {
                const response = await fetch(...args);
                const url = new URL(args[0], location.href);
                if (url.searchParams.get("route") === "/slow" || url.pathname.endsWith("/slow")) {
                    const html = await response.text();
                    window.loadedReaderAssets =
                        html.includes('src="/assets/ui.js"') || html.includes("data-initial-theme");
                    const bytes = new TextEncoder().encode(html);
                    if (Number(response.headers.get("content-length")) !== bytes.length)
                        throw new Error("Page length must match its serialized UTF-8 body");
                    await new Promise((resolve) => {
                        window.releaseSlowHeaders = resolve;
                    });
                    let canceled = false;
                    const body = new ReadableStream({
                        start(controller) {
                            const split = Math.floor(bytes.length / 2);
                            window.releaseSlowChunk = () =>
                                controller.enqueue(bytes.slice(0, split));
                            window.releaseSlowPage = () => {
                                window.slowPageReturned = true;
                                if (canceled) return;
                                controller.enqueue(bytes.slice(split));
                                controller.close();
                            };
                        },
                        cancel() {
                            canceled = true;
                        },
                    });
                    const headers = new Headers(response.headers);
                    if (window.slowUnknownLength) headers.delete("content-length");
                    return new Response(body, { headers });
                }
                return response;
            };
        });
        const slow = page.locator("#nav-groups a").filter({ hasText: /^Slow$/ });
        await slow.click();
        await page.waitForFunction(() => !!window.releaseSlowHeaders);
        if (product === "reader")
            assert.equal(await page.evaluate(() => window.loadedReaderAssets), false);
        ui.resolve();
        assert.equal(await slow.getAttribute("aria-current"), "page");
        assert.equal(await slow.getAttribute("aria-busy"), "true");
        assert.equal(await slow.locator(".nav-label").getAttribute("data-nav-loading"), "pending");
        const pending = await slow.locator(".nav-label").evaluate(async (label) => {
            const animation = label.getAnimations()[0];
            if (!animation) throw new Error("The fill must start before response headers arrive");
            await animation.ready;
            await new Promise((resolve) => requestAnimationFrame(resolve));
            const started = parseFloat(getComputedStyle(label).getPropertyValue("--nav-progress"));
            animation.pause();
            animation.currentTime = Number(animation.effect.getTiming().duration) / 5;
            const style = getComputedStyle(label);
            return {
                started,
                progress: parseFloat(style.getPropertyValue("--nav-progress")),
                iterations: animation.effect.getTiming().iterations,
                clip: style.backgroundClip,
                decoration: style.textDecorationLine,
            };
        });
        assert(pending.started > 0);
        assert(pending.progress > 0);
        assert.equal(pending.iterations, 1);
        assert.equal(pending.clip, "text");
        assert.equal(pending.decoration, "none");
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.waitForFunction(
            () =>
                document.querySelector('[data-nav-loading="pending"]').getAnimations().length === 0,
        );
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.emulateMedia({ forcedColors: "active" });
        const forced = await slow.locator(".nav-label").evaluate((label) => ({
            color: getComputedStyle(label).color,
            animation: getComputedStyle(label).animationName,
        }));
        assert.notEqual(forced.color, "rgba(0, 0, 0, 0)");
        assert.equal(forced.animation, "none");
        await page.emulateMedia({ forcedColors: "none" });
        await page.evaluate(() => window.releaseSlowHeaders());
        await page.waitForFunction(() => !!window.releaseSlowChunk);
        await page.evaluate(() => window.releaseSlowChunk());
        await page.waitForFunction(() => {
            const label = document.querySelector('[data-nav-loading="bytes"]');
            return parseFloat(label?.style.getPropertyValue("--nav-progress")) > 0;
        });
        const fill = await slow.locator(".nav-label").evaluate(async (label) => {
            const animation = label.getAnimations()[0];
            if (!animation) throw new Error("Byte progress must interpolate smoothly");
            await animation.ready;
            animation.pause();
            animation.currentTime = 120;
            const intermediate = parseFloat(
                getComputedStyle(label).getPropertyValue("--nav-progress"),
            );
            animation.finish();
            const range = document.createRange();
            range.selectNodeContents(label);
            return {
                intermediate,
                amount: parseFloat(label.style.getPropertyValue("--nav-progress")),
                width: Math.min(label.clientWidth, range.getBoundingClientRect().width),
                clip: getComputedStyle(label).backgroundClip,
            };
        });
        assert(Math.abs(fill.amount / fill.width - 0.5) < 0.01);
        assert(fill.intermediate > 0 && fill.intermediate < fill.amount);
        assert.equal(fill.clip, "text");
        const toggle = slow.locator("..").locator(".nav-tree-toggle");
        await toggle.click();
        assert.equal(await toggle.getAttribute("aria-expanded"), "true");
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Fast$/ })
            .click();
        await page.getByText("fast document content.", { exact: true }).last().waitFor();
        await page.evaluate(() => window.releaseSlowPage());
        await page.waitForFunction(() => window.slowPageReturned);
        await page.evaluate(
            () =>
                new Promise((resolve) =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
        );
        assert.equal(
            await page.evaluate(
                () => document.getElementById("sidebar") === window.retainedSidebar,
            ),
            true,
        );
        assert.equal(await page.locator("#nav-groups a.cur").innerText(), "Fast");
        assert.match(await page.locator("main").innerText(), /fast document content/);
        assert.equal(await page.locator("main").getAttribute("aria-busy"), null);
        const completeFill = async (link) => {
            await link.locator('[data-nav-loading="complete"]').waitFor();
            assert.equal(await link.getAttribute("aria-busy"), null);
            const fill = await link.locator(".nav-label").evaluate((label) => {
                const style = getComputedStyle(label);
                const swatch = document.createElement("span");
                swatch.style.color = "var(--c-accent)";
                label.parentElement.append(swatch);
                const accent = getComputedStyle(swatch).color;
                swatch.remove();
                return {
                    color: style.color,
                    accent,
                    background: style.backgroundImage,
                    animation: style.animationName,
                };
            });
            assert.equal(fill.color, fill.accent);
            assert.equal(fill.background, "none");
            assert.equal(fill.animation, "none");
        };
        const fast = page.locator("#nav-groups a").filter({ hasText: /^Fast$/ });
        await completeFill(fast);
        assert.equal(await slow.locator("[data-nav-loading]").count(), 0);
        assert.equal(await slow.getAttribute("aria-busy"), null);
        assert.equal(
            await slow.evaluate(
                (link) =>
                    performance.getEntriesByName(`dooc:navigation:${link.getAttribute("href")}`)
                        .length,
            ),
            0,
            "Canceled loads must not train the duration estimate",
        );
        for (const unknown of [false, true]) {
            await page.evaluate((unknown) => {
                window.slowUnknownLength = unknown;
                delete window.releaseSlowHeaders;
                delete window.releaseSlowChunk;
            }, unknown);
            const estimate = await slow.evaluate((link) => {
                const name = `dooc:navigation:${link.getAttribute("href")}`;
                const previous = performance.getEntriesByName(name).at(-1)?.duration;
                const recent = performance.getEntriesByName("dooc:navigation").at(-1)?.duration;
                link.click();
                const label = link.querySelector(".nav-label");
                const animation = label.getAnimations()[0];
                if (!animation) throw new Error("A new load must start a single estimated fill");
                const duration = animation.effect.getTiming().duration;
                animation.finish();
                return { previous, recent, duration };
            });
            const expected = Math.max(240, estimate.previous ?? estimate.recent) * 3;
            assert(
                Math.abs(estimate.duration - expected) < 0.001,
                `Expected a ${expected} ms fill, got ${estimate.duration} ms`,
            );
            if (unknown) assert(estimate.previous > 0, "Revisits use this destination's duration");
            await page.waitForFunction(() => !!window.releaseSlowHeaders);
            assert.equal(await fast.locator("[data-nav-loading]").count(), 0);
            await page.evaluate(() => window.releaseSlowHeaders());
            await page.waitForFunction(() => !!window.releaseSlowChunk);
            await page.evaluate(() => window.releaseSlowChunk());
            await slow.locator(`[data-nav-loading="${unknown ? "pending" : "bytes"}"]`).waitFor();
            const held = await slow.locator(".nav-label").evaluate((label) => {
                const range = document.createRange();
                range.selectNodeContents(label);
                return (
                    parseFloat(getComputedStyle(label).getPropertyValue("--nav-progress")) /
                    Math.min(label.clientWidth, range.getBoundingClientRect().width)
                );
            });
            assert(
                held >= 0.899 && held < 1,
                "Late byte metadata must not reverse or complete the fill",
            );
            await page.evaluate(() => window.releaseSlowPage());
            await page.getByText("slow document content.", { exact: true }).last().waitFor();
            await completeFill(slow);
            await fast.click();
            await page.getByText("fast document content.", { exact: true }).last().waitFor();
            await completeFill(fast);
            assert.equal(await slow.locator("[data-nav-loading]").count(), 0);
        }
    }
});

browserTest("Browser workspace persistence, themes and branches", async (page) => {
    await testBrowserWorkspace(page, urls.web);
});

browserTest("Working folders open discovered documents and receive Git clones", (page) =>
    testWorkspaceFolder(page, urls.web, join(root, "clone-source")),
);

for (const product of ["editor", "reader"])
    browserTest(
        `The same ${product} can choose a folder or start with a configured workspace`,
        async (page) => {
            const project = join(root, "workspace");
            const app = product === "editor" ? urls.web : await start(product, "web", project);
            const service = await start(product, "node", project, [
                "--client-origin",
                new URL(app).origin,
            ]);
            await page.goto(app);
            if (product === "editor") await page.locator("#editor-open-workspace:enabled").click();
            const chooser = page.getByRole("dialog", { name: "Open project" });
            await chooser.getByRole("button", { name: "Choose folder" }).waitFor();
            assert.equal(
                await chooser.locator('[data-method="server"], input[name="server"]').count(),
                0,
            );
            await page.route("**/dooc-client.json", async (route) => {
                const response = await route.fetch();
                await route.fulfill({
                    response,
                    json: { ...(await response.json()), server: service },
                });
            });
            await page.reload();
            await page
                .locator(product === "editor" ? "#cm .cm-content" : "main article")
                .first()
                .waitFor();
            assert.equal(await page.locator("#workspace-chooser").count(), 0);
            if (product === "reader")
                assert.equal(await page.locator("#cm .cm-content").count(), 0);
        },
    );

browserTest(
    "A CLI editor can switch from its project to a writable device folder",
    async (page) => {
        const project = join(root, "cli-folder-switch");
        mkdirSync(project);
        writeFileSync(join(project, "dooc.yaml"), "document: {title: Original, url: guide.md}\n");
        writeFileSync(join(project, "guide.md"), "Original CLI document");
        await open(page, await start("editor", "node", project));
        await page.evaluate(async () => {
            const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(
                "device",
                { create: true },
            );
            for (const [name, text] of [
                ["dooc.yaml", "document: {title: Folder, url: guide.md}\n"],
                ["guide.md", "Device folder document"],
            ]) {
                const file = await directory.getFileHandle(name, { create: true });
                const output = await file.createWritable();
                await output.write(text);
                await output.close();
            }
            window.showDirectoryPicker = async ({ mode }) => {
                if (mode !== "readwrite") throw new Error("Expected write access");
                return directory;
            };
        });
        await page.locator("#editor-open-workspace").click();
        const chooser = page.getByRole("dialog", { name: "Open project" });
        assert.equal(
            await chooser
                .getByRole("tab", { name: "Folder", exact: true })
                .getAttribute("aria-selected"),
            "true",
        );
        await chooser.getByRole("button", { name: "Choose folder", exact: true }).click();
        const editor = page.locator("#cm .cm-content");
        await editor.filter({ hasText: "Device folder document" }).waitFor();
        await editor.fill("Saved to the selected folder");
        await editor.press("Control+s");
        await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
        assert.equal(
            await page.evaluate(async () => {
                const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(
                    "device",
                );
                return (await (await directory.getFileHandle("guide.md")).getFile()).text();
            }),
            "Saved to the selected folder\n",
        );
        assert.equal(readFileSync(join(project, "guide.md"), "utf8"), "Original CLI document");
    },
);

browserTest("A server-only reader connects to its configured workspace", async (page) => {
    await page.route("**/dooc-client.json", (route) =>
        route.fulfill({ json: { worker: false, readOnly: true, server: urls.reader } }),
    );
    await page.goto(urls.reader);
    await page.locator("main article").first().waitFor();
    assert.equal(await page.locator("#workspace-chooser").count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("dooc.browser.workspaces")), null);
});

test("WebMCP provides editor controls and read-only tools in the reader", {
    timeout: 120_000,
}, async () => {
    const webMcpBrowser = await chromium.launch({
        args: ["--enable-features=WebMCPTesting", "--enable-blink-features=WebMCP,WebMCPTesting"],
    });
    try {
        await testBrowserMcp(await webMcpBrowser.newPage(), urls.web);
        const reader = await webMcpBrowser.newPage();
        await open(
            reader,
            await start("reader", "node", join(root, "workspace"), ["--only", "web-mcp"]),
            false,
        );
        await reader.waitForFunction(async () =>
            (await (document.modelContext ?? navigator.modelContext).getTools()).some(
                (tool) => tool.name === "read_doc",
            ),
        );
        const toggle = reader.locator("#sidebar-toggle");
        const expanded = await toggle.getAttribute("aria-expanded");
        assert.equal(await reader.locator("#open-mcp").count(), 0);
        await toggle.click();
        assert.notEqual(await toggle.getAttribute("aria-expanded"), expanded);
        assert.equal(await reader.locator("#open-mcp").count(), 0);
    } finally {
        await webMcpBrowser.close();
    }
});

for (const product of ["editor", "reader"])
    for (const mcp of [false, true])
        browserTest(`Browser Worker capabilities (${product}, MCP=${mcp})`, async (page) => {
            const url = await start(product, "web", join(root, "workspace"), [
                "--only",
                mcp ? "web-mcp" : "client",
            ]);
            await testWorkerModes(page, url, product === "reader", mcp);
        });

browserTest("Socket workspace branches and unavailable workspaces", async (page) => {
    const project = join(root, "branches");
    mkdirSync(project);
    const git = (...args) =>
        execFileSync("git", ["-C", project, ...args], {
            env: Object.fromEntries(
                Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
            ),
            stdio: "pipe",
        });
    git("init", "-b", "main");
    git("config", "user.name", "Workspace Test");
    git("config", "user.email", "fixture@dooc.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", devNull);
    writeFileSync(
        join(project, "dooc.yaml"),
        "system: { default_lang: eng }\ndocument: { title: Guide, url: guide.md }\n",
    );
    const guide = join(project, "guide.md");
    writeFileSync(guide, "# Workspace guide\n");
    git("add", "dooc.yaml", "guide.md");
    git("commit", "-m", "Create feature workspace");
    git("branch", "feature");
    writeFileSync(guide, "# Main workspace guide\n");
    git("commit", "-am", "Update the main guide");
    git("switch", "-c", "unavailable");
    git("rm", "dooc.yaml");
    git("commit", "-m", "Remove workspace manifest");
    git("switch", "main");
    await testSocketWorkspace(page, await start("editor", "node", project));
    await testUnavailableWorkspaceBranch(page, "unavailable");
});

browserTest("Browser extension storage", async (page) => {
    const file = join(root, "sample-extension.zip");
    execFileSync(process.execPath, ["--import", "tsx", "scripts/build/sample-extension.mjs", file]);
    await blank(page);
    await inject(page, "extensions");
    await page.evaluate(
        (data) =>
            window.testExtensionStorage(
                new File(
                    [Uint8Array.from(atob(data), (character) => character.charCodeAt(0))],
                    "sample-extension.zip",
                ),
            ),
        readFileSync(file).toString("base64"),
    );
});

browserTest(
    "Development editor and reader share saved content and mounted navigation",
    async (page) => {
        const project = join(root, "development");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            `system:
  default_lang: eng
document:
  title: Development
  url: guide.md
  icon: {light: icon.svg, dark: dark.svg}
  children:
    - document:
        title: Details
        url: details.md
`,
        );
        const source = join(project, "guide.md");
        const icon = join(project, "icon.svg");
        writeFileSync(icon, '<svg viewBox="0 0 8 8"><circle r="1"/></svg>');
        writeFileSync(join(project, "dark.svg"), '<svg viewBox="0 0 8 8"><circle r="3"/></svg>');
        writeFileSync(source, "Shared development document.\n");
        writeFileSync(join(project, "details.md"), "Development details.\n");
        const editorUrl = await start("editor", "node", project, [], true);
        const readerUrl = await start("reader", "node", project, [], true);
        const readerApplication = applications.at(-1);
        assert.notEqual(new URL(editorUrl).port, new URL(readerUrl).port);
        const reader = await page.context().newPage();
        const errors = [];
        reader.on("pageerror", (error) => errors.push(error.message));
        await open(page, editorUrl);
        await open(reader, readerUrl, false);
        assert.equal(await reader.locator("#cm").count(), 0);
        assert.equal(await reader.title(), "Development");
        const favicon = await reader
            .locator('head link[data-document-icon="light"]')
            .getAttribute("href");
        assert.match(Buffer.from(favicon.split(",")[1], "base64").toString(), /<circle r="1"\/>/);
        const editor = page.locator("#cm .cm-content");
        await editor.focus();
        await page.keyboard.press("Control+End");
        await page.keyboard.insertText("\nShared saved edit.");
        await editor.press("Control+s");
        await page.waitForFunction(() => document.getElementById("save").dataset.state === "saved");
        await reader.waitForFunction(() =>
            document.querySelector("main article")?.textContent.includes("Shared saved edit."),
        );
        assert(readFileSync(source, "utf8").includes("Shared saved edit."));
        await reader.locator(".nav-row a", { hasText: "Details" }).click();
        await reader.waitForFunction(() =>
            document.querySelector("main article")?.textContent.includes("Development details."),
        );
        assert.equal(new URL(reader.url()).pathname, "/details");
        assert.equal(await reader.title(), "Development");
        assert.equal(
            await reader.locator('head link[data-document-icon="light"]').getAttribute("href"),
            favicon,
        );
        await reader.locator("#site-title").click();
        await reader.waitForURL((url) => url.pathname === "/");
        await reader.locator('#site-title[aria-current="page"]').waitFor();
        writeFileSync(source, "Updated from the shared development source.\n");
        for (const current of [page, reader])
            await current.waitForFunction(() =>
                document
                    .querySelector("main article")
                    ?.textContent.includes("Updated from the shared development source."),
            );
        assert(
            (await editor.textContent()).includes("Updated from the shared development source."),
        );
        writeFileSync(icon, '<svg viewBox="0 0 8 8"><circle r="2"/></svg>');
        await reader.waitForFunction(() =>
            atob(
                document.querySelector('head link[data-document-icon="light"]').href.split(",")[1],
            ).includes('<circle r="2"/>'),
        );
        writeFileSync(join(project, "dark.svg"), '<svg viewBox="0 0 8 8"><circle r="4"/></svg>');
        await reader.waitForFunction(() =>
            [
                document.querySelector('head link[data-document-icon="dark"]')?.href,
                document.querySelector('#site-icon-slot img[data-theme-variant="dark"]')?.src,
            ].every((source) => source && atob(source.split(",")[1]).includes('<circle r="4"/>')),
        );
        assert.equal(await reader.title(), "Development");
        assert.deepEqual(errors, []);
        await reader.close();
        await readerApplication.close();
        assert.equal((await fetch(editorUrl)).status, 200);
    },
);

for (const dirty of [false, true]) {
    browserTest(
        `Manifest hot reload preserves ${dirty ? "unsaved" : "saved"} content`,
        async (page) => {
            const project = join(root, dirty ? "hmr-dirty" : "hmr-clean");
            mkdirSync(join(project, "contents/md"), { recursive: true });
            const manifest = join(project, "dooc.yaml");
            const source = join(project, "contents/md/guide.md");
            const writeManifest = (title, extra = false) =>
                writeFileSync(
                    manifest,
                    `system:\n  default_lang: eng\ndocument:\n  sidebar:\n    title: {eng: Test site}\n  children:\n    - document:\n        url: contents/md/guide.md\n        title: ${title}\n${extra ? "    - document:\n        url: contents/md/extra.md\n        title: Extra page\n" : ""}`,
                );
            writeManifest("Old title");
            writeFileSync(source, "Original body.\n");
            writeFileSync(join(project, "contents/md/extra.md"), "Extra body.\n");
            const url = await start("editor", "node", project);
            await open(page, new URL("guide", url).href);
            await page.evaluate(() => {
                const autosave = document.getElementById("opt-autosave");
                autosave.checked = false;
                autosave.dispatchEvent(new Event("change"));
                window.hmrDocument = document;
            });
            const editor = page.locator("#cm .cm-content");
            if (dirty) {
                await editor.focus();
                await page.keyboard.press("Control+End");
                await page.keyboard.insertText("\nUnsaved paragraph.");
                await page.keyboard.press("Shift+Home");
            }
            const content = await editor.textContent();
            const selection = await page.evaluate(() => getSelection().toString());
            writeManifest("New title", true);
            await page.waitForFunction(() => document.title === "New title — Test site");
            await page.waitForFunction(() =>
                document.querySelector("#nav-docs")?.textContent.includes("Extra page"),
            );
            assert.equal(await editor.textContent(), content);
            assert.equal(await page.evaluate(() => getSelection().toString()), selection);
            assert.equal(await page.evaluate(() => window.hmrDocument === document), true);
            assert.equal(
                await page.locator("#nav-docs a.cur .nav-label").textContent(),
                "New title",
            );
            assert.equal(await page.locator("main h1").count(), 0);
            assert.equal(readFileSync(source, "utf8"), "Original body.\n");
            if (dirty) {
                await page.keyboard.press("Control+z");
                assert(!(await editor.textContent()).includes("Unsaved paragraph."));
                await page.keyboard.press("Control+Shift+z");
                assert((await editor.textContent()).includes("Unsaved paragraph."));
            } else {
                await editor.focus();
                await page.keyboard.press("Control+End");
                await page.keyboard.insertText("\nSaved paragraph.");
            }
            await page.locator("#save").click();
            await page.waitForFunction(
                () => document.getElementById("save").dataset.state === "saved",
            );
            assert(
                readFileSync(source, "utf8").includes(
                    dirty ? "Unsaved paragraph." : "Saved paragraph.",
                ),
            );
            assert(readFileSync(manifest, "utf8").includes("title: New title"));
            assert(!readFileSync(manifest, "utf8").includes("title: Old title"));
        },
    );
}

browserTest(
    "manifest settings complete paths, preserve drafts, and reject conflicting saves",
    async (page) => {
        const project = join(root, "manifest-settings");
        mkdirSync(join(project, "contents/md"), { recursive: true });
        writeFileSync(
            join(project, "dooc.yaml"),
            "system:\n  default_lang: eng\ndocument:\n  title: Manifest settings\n  url: contents/md/guide.md\n  icon: {light: light.svg, dark: dark.svg}\n",
        );
        writeFileSync(join(project, "contents/md/guide.md"), "Guide body.\n");
        for (const theme of ["light", "dark"])
            writeFileSync(
                join(project, `${theme}.svg`),
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>',
            );
        await testManifestSettings(page, await start("editor", "node", project), project);
    },
);

browserTest(
    "manifest settings work without Markdown pages and preserve named manifests",
    async (page) => {
        const project = join(root, "empty-manifest");
        mkdirSync(project);
        const file = join(project, "team.dooc.yaml");
        writeFileSync(file, "document: {title: Empty workspace}\n");
        await testEmptyManifestSettings(page, await start("editor", "node", file), file);
        assert.equal(existsSync(join(project, "dooc.yaml")), false);
    },
);

browserTest(
    "Library and Format keep file sources, inline controls and native previews in server and browser workspaces",
    async (page) => {
        for (const runtime of ["node", "web"]) {
            const project = join(root, `format-${runtime}`);
            const files = {
                "dooc.yaml": `system:
  library: [urls, url-previews, skills]
  skills: [.agents/skills/review-docs/SKILL.md]
  format:
    ts: {codeblock: false, folders: [src]}
    svg: {folders: [assets]}
    issue: {codeblock: true}
json_subformats:
  - {ext: issue, format: json, schema: issue.schema.json}
document: {title: Formats, url: guide.md}
`,
                "guide.md":
                    '[Reference](https://example.com/)\n\n![](format/media/images?view=grid&columns=2&rows=1&folder=assets)\n\n```typescript\nconst inlineOnly = true;\n```\n\n```issue\n{"title":"Inline issue"}\n```\n',
                ".agents/skills/review-docs/SKILL.md":
                    "---\nname: review-docs\ndescription: Review clarity.\n---\nCheck the document checklist.\n",
                "assets/nested/second.svg":
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect x="2" y="2" width="16" height="16"/></svg>',
                "assets/third.svg":
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M10 2 18 18H2Z"/></svg>',
                "src/example.ts": "export const fileOnly = 42;\n",
                "assets/logo.svg":
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><title>Fig.logo</title><circle cx="10" cy="10" r="8"/></svg>',
                "issue.schema.json": '{"type":"object","properties":{"title":{"type":"string"}}}',
                "record.issue": '{"title":"File issue"}',
            };
            for (const [file, content] of Object.entries(files)) {
                mkdirSync(join(project, file, ".."), { recursive: true });
                writeFileSync(join(project, file), content);
            }
            const url = await start("editor", runtime, project);
            if (runtime === "node") await open(page, url);
            else {
                await page.goto(url);
                await page.locator("#editor-open-workspace").click();
                await page.getByRole("tab", { name: "New", exact: true }).click();
                await page.getByRole("radio", { name: "Browser storage" }).check();
                await page
                    .getByRole("dialog")
                    .getByRole("button", { name: "Create project", exact: true })
                    .click();
                await page.locator("#cm .cm-content").waitFor({ timeout: 90_000 });
                await page.evaluate(async (files) => {
                    const connection = window.__doocConnections.items.get(
                        window.__doocConnections.active,
                    );
                    for (const file of [
                        ...Object.keys(files).filter((file) => file !== "dooc.yaml"),
                        "dooc.yaml",
                    ]) {
                        const request = (input) =>
                            connection.fetch("/api/textfile", {
                                method: "POST",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({ file, ...input }),
                            });
                        const previous = await (await request({ action: "read" })).json();
                        const response = await request({
                            action: "save",
                            content: files[file],
                            base: previous.content ?? null,
                        });
                        if (!response.ok) throw new Error(await response.text());
                    }
                }, files);
                await page.reload();
                await page.locator("#editor-open-workspace").click();
                await page.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
                await page
                    .getByRole("dialog")
                    .getByRole("button", { name: "Open project", exact: true })
                    .click();
                await page.locator("#cm .cm-content").waitFor({ timeout: 90_000 });
            }
            const embed = page.locator(".preview-pane.active .format-collection");
            await embed.locator(".subformat-card").first().waitFor();
            assert.equal(
                await embed.locator("[data-format-layout]").getAttribute("title"),
                "Grid layout: 2 × 1",
            );
            assert.equal(await embed.locator(".subformat-card").count(), 2);
            await page.locator("#nav-library a").click();
            await page.locator('.resource-tabs a[aria-current="page"]').waitFor();
            assert.equal(await page.locator('.resource-tabs a[href$="/codeblocks"]').count(), 0);
            assert(
                await page
                    .locator(".resource-results")
                    .innerText()
                    .then((text) => text.includes("https://example.com/")),
            );
            await page.locator('.resource-tabs a[href$="/skills"]').click();
            const skill = page.locator(".resource-skill");
            await skill.waitFor();
            assert.equal(await skill.locator("summary > svg").count(), 1);
            await skill.locator("summary .resource-name").click();
            await skill.locator(".resource-body").waitFor();
            assert((await skill.innerText()).includes("Check the document checklist."));
            await page.locator(".pane-resource [data-resource-search]").fill("missing-skill");
            assert.equal(await skill.isVisible(), false);
            await page.locator(".pane-resource [data-resource-search]").fill("review");
            await skill.locator("[data-resource-source]").click();
            await page
                .locator('.cm-textfile[data-file=".agents/skills/review-docs/SKILL.md"]')
                .waitFor();
            await page.locator("#nav-format a").click();
            const picker = page.locator("[data-format-path]");
            await page
                .locator('.pane-resource [data-subformat-embed="format/all"] .subformat-card')
                .first()
                .waitFor();
            const recordIds = await page
                .locator(".pane-resource .subformat-card-details[id]")
                .evaluateAll((items) => items.map((item) => item.id));
            assert.equal(
                new Set(recordIds).size,
                recordIds.length,
                "Inline records retain unique controls",
            );
            await picker.selectOption("codes/ts");
            const tsItems = page.locator(
                '.pane-resource [data-subformat-embed="format/codes/ts"] .subformat-card',
            );
            await tsItems.waitFor();
            assert.equal(await tsItems.count(), 1);
            assert((await tsItems.innerText()).includes("fileOnly"));
            assert(!(await tsItems.innerText()).includes("inlineOnly"));
            await picker.selectOption("media/svg");
            const media = page.locator('.pane-resource [data-subformat-embed="format/media/svg"]');
            await media.locator(".format-preview iframe, .format-preview img").first().waitFor();
            await media.locator("[data-format-layout]").click();
            const resize = media.locator("[data-format-grid-resize]");
            const popupBox = await media.locator(".format-layout-popover").boundingBox();
            const editorBox = await resize.boundingBox();
            assert.equal(editorBox.width, editorBox.height);
            const cellBox = await resize.locator(".format-grid-boxes > rect").first().boundingBox();
            assert(Math.abs(cellBox.width - cellBox.height) < 1);
            const drag = async (x, y) => {
                const box = await resize.boundingBox();
                await page.mouse.move(box.x + box.width - 4, box.y + box.height - 4);
                await page.mouse.down();
                await page.mouse.move(box.x + box.width - 4 + x, box.y + box.height - 4 + y, {
                    steps: 5,
                });
            };
            await drag(48, 48);
            const growing = await media.locator(".format-layout-popover").boundingBox();
            assert.equal(growing.width, popupBox.width);
            assert.equal(growing.height, popupBox.height);
            assert.equal(await resize.locator(".format-grid-boxes > rect").count(), 30);
            assert(
                (await resize.locator(".format-grid-boxes > rect").first().boundingBox()).width <
                    cellBox.width,
            );
            await page.mouse.up();
            await drag(48, 48);
            assert.equal(await resize.locator(".format-grid-boxes > rect").count(), 2);
            assert.equal(await resize.locator(".format-grid-ellipsis").count(), 1);
            assert.equal(await media.locator(".format-grid-size output").innerText(), "9 × 8");
            await page.mouse.up();
            await drag(-112, -112);
            await page.mouse.up();
            assert.equal(await media.locator(".format-grid-size output").innerText(), "2 × 1");
            await page.keyboard.press("Escape");
            await page.waitForFunction(
                () =>
                    document.querySelectorAll(".pane-resource .format-collection .subformat-card")
                        .length === 2,
            );
            await media.getByRole("button", { name: "Next", exact: true }).click();
            assert.equal(await media.locator(".subformat-card").count(), 1);
            await media.locator("[data-format-folder]").selectOption("assets/nested");
            assert.equal(await media.locator(".subformat-card").count(), 1);
            assert((await media.innerText()).includes("second.svg"));
            await picker.selectOption("issue");
            await page
                .locator('.pane-resource [data-resource-inline][data-resource-group="issue"]')
                .waitFor();
            await page.locator("#nav-manifest a").click();
            const toggle = page.locator('[name="system.format.ts.codeblock"]');
            await toggle.selectOption("true");
            await toggle.press("ControlOrMeta+s");
            await page.waitForFunction(
                () => document.querySelector("#manifest-manager")?.dataset.dirty === "false",
            );
            await page.locator("#nav-format a").click();
            await picker.selectOption("codes/ts");
            await page.waitForFunction(
                () =>
                    document.querySelectorAll(".pane-resource .format-collection .subformat-card")
                        .length === 2,
            );
            await page.locator(".nav-create").first().click();
            await page.locator('[data-page-type="format"]').click();
            await page.locator('#nav-subformat-menu [data-page="svg"]').click();
            await page.locator('#nav-page-menu[aria-busy="true"]').waitFor({ state: "detached" });
            await page.locator("#nav-manifest a").click();
            await page.locator("#manifest-manager").waitFor();
            await page.locator('#nav-docs a[title="svg" i]').click();
            const svgPage = page.locator(
                'main:not([aria-busy="true"]) [data-subformat-embed="format/svg"]',
            );
            await svgPage
                .locator('.format-card iframe[data-doc-figure-frame="svg"]')
                .first()
                .waitFor();
            assert.equal(await svgPage.locator(".format-card").count(), 3);
            await svgPage.locator('[data-format-view="table"]').click();
            const rows = svgPage.locator("tbody tr");
            await rows.nth(2).waitFor();
            assert.equal(await rows.count(), 3);
        }
    },
);

for (const scenario of [
    testRootContents,
    testPanelResizeFocus,
    testEditorResizeRange,
    testSidebarEditing,
    testSubformatDrafts,
    testRemovalFileTree,
])
    browserTest(scenario.name, (page) => scenario(page, root, start, open));
