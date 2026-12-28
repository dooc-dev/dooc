import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { buildBundle } from "../../dist/server/build.js";
import { browserTest, open, root, start } from "./browser-fixture.mjs";
import { testCatalogDrafts, testCatalogPublication } from "./catalog-viewers.mjs";
import { testInlineRules } from "./inline-rules.mjs";
import { checkViewerSize, openResourceTab } from "./interactive-preview.mjs";
import { testViewerLoading } from "./viewer-loading.mjs";

const fixture = (name) => {
    const project = join(root, name);
    cpSync("sample/examples/file-viewers", project, { recursive: true });
    return project;
};

async function panelFor(page, url, editor = true) {
    const manager = await page.context().newPage();
    await open(manager, url, editor);
    await manager.locator(editor ? "#nav-extensions a" : "#nav-extensions").click();
    const panel = manager.getByRole("region", { name: "File viewers" });
    await panel.getByText("Project viewers", { exact: true }).waitFor();
    const review = async (row, accept = true) => {
        await row.getByRole("button", { name: /^Review (viewer|update)$/ }).click();
        const dialog = manager.getByRole("dialog", { name: "Review viewer" });
        await dialog.waitFor();
        assert.match(await dialog.innerText(), /SHA-256 [a-f0-9]{64}/);
        assert.match(await dialog.locator("textarea").inputValue(), /export default/);
        await dialog.getByRole("button", { name: accept ? "Trust and enable" : "Cancel" }).click();
    };
    return { manager, panel, review };
}

browserTest(
    "Project viewers use shipped modules and approved local files in embeds and fences",
    async (page) => {
        const project = fixture("local-viewers");
        const file = join(project, "summary/viewer.js");
        const initial = readFileSync(file, "utf8");
        writeFileSync(file, `globalThis.moduleRan = true;\n${initial}`);
        const url = await start("editor", "node", project);
        await open(page, url);
        const note = page.locator('main dooc-file-view[data-file="meeting.note"]').first();
        const fallback = note.getByRole("link", { name: "A note" });
        await fallback.waitFor();
        const table = page
            .locator('main dooc-file-view[data-file="schedule.data"] dooc-viewer-table')
            .first();
        await table.getByText("Introductions", { exact: true }).waitFor();
        const tableElement = await table.elementHandle();
        const blocks = page.locator("article .codeblk");
        const block = blocks.first();
        const summary = block.getByRole("button", { name: "Summary", exact: true });
        const record = block.getByRole("button", { name: "Record", exact: true });
        const json = block.getByRole("button", { name: "JSON", exact: true });
        await block.locator(".inline-view dd").first().waitFor();
        assert.equal(await record.getAttribute("aria-pressed"), "true");
        assert.equal(await record.locator("svg").count(), 1);
        assert.equal(await json.locator("svg").count(), 1);
        assert.equal(await summary.count(), 0);
        const { manager, panel, review } = await panelFor(page, url);
        await panel.locator('[data-viewer-name="map"] > svg').waitFor({ state: "attached" });
        const row = panel.locator("[data-viewer-source]").filter({ hasText: ".note" });
        await review(row, false);
        assert.equal(await manager.evaluate(() => globalThis.moduleRan), undefined);
        assert.equal(await page.evaluate(() => globalThis.moduleRan), undefined);
        await fallback.waitFor();
        await review(row);
        await note.getByText("Team meeting", { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => globalThis.moduleRan), true);
        assert.equal(await summary.count(), 0);
        await review(
            panel
                .locator("[data-viewer-source]")
                .filter({ hasText: "summary/viewer.js" })
                .filter({ hasText: ".json" }),
        );
        await block.locator(".inline-view strong").getByText("Workshop").waitFor();
        assert.equal(await summary.getAttribute("aria-pressed"), "true");
        assert.equal(await summary.innerText(), "Summary");
        assert.match(
            await summary.locator(".inline-rule-icon").getAttribute("style"),
            /data:image\/svg\+xml;base64,/,
        );
        assert.deepEqual(await block.locator(".inline-rule").allTextContents(), [
            "Summary",
            "Record",
        ]);
        await blocks.nth(1).locator(".inline-view dd").getByText("North").waitFor();
        assert.equal(
            await blocks.nth(1).getByRole("button", { name: "Summary", exact: true }).count(),
            0,
        );
        const checkSize = await checkViewerSize(block);
        await block.getByText("09:15 · Map a route · Ren", { exact: true }).waitFor();
        await record.click();
        await block.locator(".inline-view dd").first().waitFor();
        await checkSize();
        assert.equal(await block.locator(".inline-view").count(), 1);
        await json.click();
        await block.locator("pre").waitFor();
        assert.equal(await json.getAttribute("aria-pressed"), "true");
        assert.equal(await record.getAttribute("aria-pressed"), "false");
        await json.click();
        assert.equal(await block.locator("pre").isVisible(), true);
        await checkSize();
        assert.equal(await tableElement.evaluate((element) => element.isConnected), true);
        const tab = await openResourceTab(page, note.locator(".."));
        await tab.getByText("Team meeting", { exact: true }).waitFor();
        writeFileSync(
            file,
            `throw new Error("Broken update"); export default class extends HTMLElement {}`,
        );
        await review(row);
        await panel.getByRole("status").filter({ hasText: "Broken update" }).waitFor();
        await note.getByText("Team meeting", { exact: true }).waitFor();
        writeFileSync(
            file,
            initial.replace("heading.textContent = ", 'heading.textContent = "Updated " + '),
        );
        await review(row);
        await tab.getByText("Updated Team meeting", { exact: true }).waitFor();
        await note.getByText("Updated Team meeting", { exact: true }).waitFor();
        assert.equal(await block.locator("pre").isVisible(), true);
        await tab.close();
        await panel.getByRole("textbox", { name: "File extension" }).fill("note");
        const assign = async (value) => {
            await panel
                .getByRole("combobox", { name: "File viewer", exact: true })
                .selectOption(value);
            await panel.getByRole("button", { name: "Apply", exact: true }).click();
        };
        await assign("");
        await fallback.waitFor();
        await assign(":default");
        await note.getByText("Updated Team meeting", { exact: true }).waitFor();
        await row.getByRole("button", { name: "Revoke approval" }).click();
        await fallback.waitFor();
        await manager.close();
    },
);

browserTest(
    "Inline viewers honor priority across asynchronous checks, reordering and revocation",
    async (page) => {
        const project = fixture("inline-priority");
        const path = join(project, "dooc.yaml");
        const manifest = parse(readFileSync(path, "utf8"));
        const choices = manifest.system.format.json.inline_viewers;
        const file = join(project, "summary/viewer.js");
        writeFileSync(
            file,
            readFileSync(file, "utf8").replace(
                "static async matches(file) {",
                `static async matches(file) {
                if (!JSON.parse(await file.text()).title) throw new Error("Unsupported input");
                if (globalThis.deferMatch)
                    await (globalThis.gate ??= new Promise(resolve => globalThis.resumeMatch = resolve));`,
            ),
        );
        const url = await start("reader", "node", project);
        await open(page, url, false);
        const blocks = page.locator("main article .codeblk");
        const first = blocks.first();
        const summary = first.locator(".inline-view strong");
        const record = first.locator(".inline-view dd").first();
        await record.waitFor();
        await page.evaluate(() => {
            globalThis.deferMatch = true;
        });
        const { manager, panel, review } = await panelFor(page, url, false);
        const row = panel
            .locator('[data-viewer-source="summary/viewer.js"]')
            .filter({ hasText: ".json" });
        await review(row);
        await page.waitForFunction(() => globalThis.resumeMatch !== undefined);
        await blocks.nth(1).locator(".inline-view dd").filter({ hasText: "North" }).waitFor();
        assert.equal(await first.locator(".inline-view").count(), 0);
        await page.evaluate(() => globalThis.resumeMatch());
        await summary.waitFor();
        choices.reverse();
        writeFileSync(path, stringify(manifest));
        await record.waitFor();
        await first.getByRole("button", { name: "Summary", exact: true }).waitFor();
        assert.deepEqual(await first.locator(".inline-rule").allTextContents(), [
            "Record",
            "Summary",
        ]);
        choices.reverse();
        choices[0].name = "Overview";
        delete choices[0].svg;
        writeFileSync(path, stringify(manifest));
        await summary.waitFor();
        const renamed = first.getByRole("button", { name: "Overview" });
        assert.equal(await renamed.getAttribute("aria-pressed"), "true");
        assert.equal(await renamed.locator(".inline-rule-icon").count(), 0);
        assert.equal(await renamed.locator("svg").count(), 0);
        await panel
            .locator("[data-viewer-source]")
            .filter({ hasText: "Overview" })
            .getByRole("button", { name: "Revoke approval" })
            .click();
        await record.waitFor();
        assert.equal(await renamed.count(), 0);
        await manager.close();
    },
);

browserTest(
    "Inline viewers work without a primary viewer and honor fence aliases",
    async (page) => {
        const project = fixture("inline-only");
        const path = join(project, "dooc.yaml");
        const manifest = parse(readFileSync(path, "utf8"));
        manifest.system.format = {
            note: { inline_viewers: ["dooc:code"] },
            ts: { codeblock: false, inline_viewers: ["dooc:code"] },
        };
        writeFileSync(path, stringify(manifest));
        writeFileSync(
            join(project, "examples.md"),
            "![A note](meeting.note)\n\n```typescript\nconst item = 1;\n```\n",
        );
        await open(page, await start("reader", "node", project), false);
        const note = page.locator('main dooc-file-view[data-file="meeting.note"]').first();
        const link = note.getByRole("link", { name: "A note" });
        const resource = note.locator("..");
        const button = resource.getByRole("button", { name: "Code", exact: true });
        await resource.locator(".inline-view pre").filter({ hasText: "Team meeting" }).waitFor();
        assert.equal(await button.getAttribute("aria-pressed"), "true");
        assert.equal(await resource.locator(".inline-view .inline-rule").count(), 0);
        const checkSize = await checkViewerSize(resource);
        await resource.getByRole("button", { name: "NOTE", exact: true }).click();
        await link.waitFor();
        await checkSize();
        const block = page.locator("article .codeblk").first();
        await block.locator(".inline-view pre").filter({ hasText: "const item" }).waitFor();
        assert.equal(await block.locator(".inline-rule").count(), 1);
        manifest.system.format = { note: { viewer: "dooc:code", inline_viewers: ["dooc:record"] } };
        writeFileSync(path, stringify(manifest));
        await note.locator(".inline-view dd").filter({ hasText: "Team meeting" }).waitFor();
        await note.getByRole("button", { name: "Subformat record" }).click();
        await note.locator("dooc-viewer-code pre").filter({ hasText: "Team meeting" }).waitFor();
        assert.equal(await resource.locator(".inline-rule").count(), 1);
    },
);

browserTest("Inline switches skip archives and ordinary source blocks", async (page) => {
    const project = fixture("inline-archives");
    const path = join(project, "dooc.yaml");
    const manifest = parse(readFileSync(path, "utf8"));
    manifest.system.format = Object.fromEntries(
        ["zip", "gz", "tar", "kmz", "lottie"].map((ext) => [
            ext,
            { inline_viewers: ["dooc:code"] },
        ]),
    );
    writeFileSync(path, stringify(manifest));
    cpSync("dooc-docs/contents/catalog/lottie/orbit.lottie", join(project, "orbit.lottie"));
    writeFileSync(
        join(project, "examples.md"),
        [
            "![](orbit.lottie)",
            ...["zip", "gz", "tar", "kmz", "json"].map((ext) => `~~~${ext}\n{}\n~~~`),
        ].join("\n\n"),
    );
    await open(page, await start("reader", "node", project), false);
    await page.locator("main dooc-viewer-lottie canvas").waitFor();
    assert.equal(await page.locator("main .codeblk-lang svg").count(), 5);
    assert.equal(await page.locator("main :is(.inline-source, .inline-rule)").count(), 0);
});

browserTest(
    "GitHub viewers require review, keep approved bytes offline and stay out of publications",
    async (page) => {
        const project = fixture("github-viewers");
        const path = join(project, "dooc.yaml");
        const manifest = parse(readFileSync(path, "utf8"));
        const source = "dooc-dev/dooc";
        const file = "main/sample/examples/file-viewers/summary/viewer.js";
        const github = `https://github.com/${source}/blob/${file}`;
        const raw = `https://raw.githubusercontent.com/${source}/${file}`;
        manifest.system.format.note.viewer = github;
        writeFileSync(path, stringify(manifest));
        let reads = 0;
        await page.context().route("https://raw.githubusercontent.com/**", (route) => {
            reads++;
            assert.equal(route.request().url(), raw);
            assert.equal(route.request().headers().referer, undefined);
            return route.fulfill({
                contentType: "text/plain",
                body: readFileSync(join(project, "summary/viewer.js")),
                headers: { "access-control-allow-origin": "*" },
            });
        });
        const url = await start("reader", "node", project);
        await open(page, url, false);
        const note = page.locator('main dooc-file-view[data-file="meeting.note"]').first();
        await note.getByRole("link", { name: "A note" }).waitFor();
        const { manager, panel, review } = await panelFor(page, url, false);
        assert.equal(reads, 0);
        await review(panel.locator("[data-viewer-source]").filter({ hasText: ".note" }));
        await note.getByText("Team meeting", { exact: true }).waitFor();
        await manager.close();
        await page.reload();
        await note.getByText("Team meeting", { exact: true }).waitFor();
        assert.equal(reads, 1);
        const html = (await buildBundle(project, { format: "html" })).data.toString();
        assert(!html.includes("data-format-viewers="));
        assert(!html.includes("class SummaryViewer"));
        assert(!html.includes(raw));
    },
);

browserTest(
    "Viewer loading keeps the pane colors and Lottie frame while the file arrives",
    (page) => testViewerLoading(page, root, start, open),
);

browserTest("Catalog separates source drafts from binary previews", (page) =>
    testCatalogDrafts(page, root, start, open),
);

browserTest("Catalog previews open offline from a publication", (page) =>
    testCatalogPublication(page, root, buildBundle),
);

browserTest("Inline rules and URL domains switch views only where they match", (page) =>
    testInlineRules(page, root, start, open),
);
