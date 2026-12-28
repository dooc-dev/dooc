import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { buildBundle } from "../../dist/server/build.js";
import { browserTest, open, root, start } from "./browser-fixture.mjs";
import { testFileViewers, testViewerTabs } from "./file-viewers.mjs";
import { checkViewerSize } from "./interactive-preview.mjs";

browserTest("File viewers preserve layout, install, update, hot swap and publish offline", (page) =>
    testFileViewers(page, root, start, open, buildBundle),
);

browserTest("Viewer tabs reload every bundled file viewer after a save", (page) =>
    testViewerTabs(page, root, start, open),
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
