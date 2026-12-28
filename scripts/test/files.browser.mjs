import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildBundle } from "../../dist/server/build.js";
import { browserTest, open, root, start } from "./browser-fixture.mjs";
import { testInteractivePreview, testLiveImageTabs } from "./interactive-preview.mjs";

browserTest(
    "Expanded interactive figures retain input, focus and running scripts across reader surfaces",
    (page) => testInteractivePreview(page, root, start, open, buildBundle),
    { hasTouch: true },
);

browserTest("Image tabs follow the original file across workspace changes", (page) =>
    testLiveImageTabs(page, root, start, open),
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
            // A late workspace refresh must keep the user's view on the same format page.
            const previous = await svgPage.elementHandle();
            await page.evaluate(() => window.__docsHmr.onContent(["assets/logo.svg"]));
            await page.waitForFunction((board) => !board.isConnected, previous);
            await rows.nth(2).waitFor();
            assert.equal(await rows.count(), 3);
            assert.equal(
                await svgPage.locator('[data-format-view="table"]').getAttribute("aria-pressed"),
                "true",
            );
        }
    },
);
