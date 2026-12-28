import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildBundle } from "../../dist/server/build.js";
import {
    blank,
    browserTest,
    inject,
    injectedTests,
    open,
    root,
    start,
    urls,
    waitForCollapsedSidebar,
} from "./browser-fixture.mjs";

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

injectedTests({
    "subformat-form": ["testSubformatForm", "testReferencedEnumForm", "testSubformatDatePicker"],
    "subformat-embeds": ["testSubformatEmbeds", "testSubformatEmbedEditor"],
    "format-gallery": ["testFormatGallery"],
    "schema-builder": ["testSchemaBuilder", "testSchemaDraftSaving", "testSchemaParameters"],
});
injectedTests({ "subformat-cards": ["testSubformatCards"] }, "reader");
