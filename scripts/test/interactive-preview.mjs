import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function openResourceTab(page, resource) {
    const action = resource.locator("[data-resource-expand] + [data-resource-open-tab]");
    const next = page.context().waitForEvent("page");
    await action.click();
    const tab = await next;
    assert.equal(await tab.evaluate(() => window.opener === null), true);
    assert.equal(await tab.locator("main, #sidebar, .resource-download-tools").count(), 0);
    return tab;
}

export async function testInteractivePreview(page, root, start, open, buildBundle) {
    const project = join(root, "interactive-preview");
    mkdirSync(project);
    writeFileSync(join(project, "dooc.yaml"), "document: {title: Guide, url: guide.md}\n");
    writeFileSync(
        join(project, "guide.md"),
        "![Counter](counter.html)\n\n![](format/html?view=list)\n\n![Sample image](sample.svg)\n\n![Portrait](portrait.png)\n",
    );
    writeFileSync(
        join(project, "counter.html"),
        `<!--fig
title: Counter
-->
<label>Note <input></label><button>Count</button><output>0</output>
<div id="notes" style="height:48px;overflow:auto" onscroll="this.dataset.scrolled=true"><p style="height:200px">Notes</p></div>
<script>let count=0;document.querySelector("button").onclick=()=>document.querySelector("output").value=++count;</script>`,
    );
    writeFileSync(
        join(project, "sample.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="teal"/></svg>',
    );
    const portrait = await page.evaluate(() => {
        const image = document.createElement("canvas");
        image.width = 180;
        image.height = 320;
        const context = image.getContext("2d");
        context.fillStyle = "teal";
        context.fillRect(0, 0, image.width, image.height);
        return image.toDataURL().split(",")[1];
    });
    writeFileSync(join(project, "portrait.png"), Buffer.from(portrait, "base64"));
    const exported = join(root, "interactive-preview.html");
    writeFileSync(exported, (await buildBundle(project, { format: "html" })).data);
    for (const product of ["editor", "reader", "publication"]) {
        const url =
            product === "publication"
                ? pathToFileURL(exported).href
                : await start(product, "node", project);
        await open(page, url, product === "editor");
        for (const [selector, ratio] of [
            ['iframe[data-doc-figure-frame="svg"]', 160 / 90],
            ['img[alt="Portrait"]', 180 / 320],
        ]) {
            const picture = page.locator(`main article .fig > ${selector}`).last();
            const { width, height, column } = await picture.evaluate((element) => {
                const { width, height } = element.getBoundingClientRect();
                return { width, height, column: element.closest("article").clientWidth };
            });
            assert.ok(Math.abs(width - column) < 1, `${product} image should fill its article`);
            assert.ok(
                Math.abs(height - width / ratio) < 1,
                `${product} image should keep its ratio`,
            );
        }
        const widget = page.locator("main article .downloadable-resource").first();
        const frame = widget.frameLocator('iframe[data-doc-figure-frame="html"]');
        const trigger = widget.locator("[data-resource-expand]");
        await frame.getByRole("textbox").fill("Before expanding");
        await frame.getByRole("button", { name: "Count" }).click();
        const htmlTab = await openResourceTab(page, widget);
        const separate = htmlTab.frameLocator("iframe");
        assert.equal(await htmlTab.title(), "counter.html");
        assert.equal(await htmlTab.locator("iframe").getAttribute("sandbox"), "allow-scripts");
        assert.equal(await separate.getByRole("textbox").inputValue(), "");
        await separate.getByRole("button", { name: "Count" }).click({ clickCount: 2 });
        assert.equal(await separate.locator("output").innerText(), "2");
        await htmlTab.close();
        assert.equal(await frame.locator("output").innerText(), "1");
        await trigger.click();
        const expanded = page.locator(".resource-modal:visible");
        const live = expanded.frameLocator("iframe");
        const initial = await expanded.boundingBox();
        const grip = expanded.getByRole("button", { name: "Resize preview" });
        const corner = await grip.boundingBox();
        const x = corner.x + corner.width / 2;
        const y = corner.y + corner.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 160, y - 120, { steps: 5 });
        await page.mouse.up();
        const resized = await expanded.boundingBox();
        assert.equal(resized.x, initial.x);
        assert.equal(resized.y, initial.y);
        assert.ok(Math.abs(resized.width - initial.width + 160) < 2);
        assert.ok(Math.abs(resized.height - initial.height + 120) < 2);
        await grip.press("ArrowRight");
        assert.equal((await expanded.boundingBox()).width, resized.width + 10);
        const sidebar = page.locator("#sidebar-toggle");
        const state = await sidebar.getAttribute("aria-expanded");
        await sidebar.click();
        assert.notEqual(await sidebar.getAttribute("aria-expanded"), state);
        await sidebar.click();
        assert.ok(await expanded.isVisible());
        if (product === "editor") {
            const editor = page.locator("#cm .cm-content");
            await editor.click({ position: { x: (await editor.boundingBox()).width - 12, y: 12 } });
            await page.keyboard.press("Control+End");
            await page.keyboard.insertText("\n\nBackground edit");
            await page
                .locator("main article")
                .getByText("Background edit", { exact: true })
                .waitFor();
        }
        assert.equal(await live.getByRole("textbox").inputValue(), "Before expanding", product);
        await live.getByRole("button", { name: "Count" }).tap();
        assert.equal(await live.locator("output").innerText(), "2", product);
        await live.locator("#notes").hover();
        await page.mouse.wheel(0, 80);
        await live.locator("#notes[data-scrolled]").waitFor();
        assert.equal(await expanded.locator(".resource-modal-bar output").innerText(), "100%");
        await expanded.locator('[data-zoom="in"]').click();
        await live.getByRole("textbox").fill("After expanding");
        await live.getByRole("textbox").press("End");
        await live.getByRole("textbox").pressSequentially("+0");
        await expanded.locator("[data-close]").click();
        assert.equal(await frame.getByRole("textbox").inputValue(), "After expanding+0", product);
        assert.equal(await frame.locator("output").innerText(), "2", product);
        assert.equal(await trigger.evaluate((button) => document.activeElement === button), true);
        await trigger.click();
        await live.getByRole("textbox").press("Escape");
        await expanded.waitFor({ state: "hidden" });
        const image = page
            .locator("main .downloadable-resource")
            .filter({ has: page.locator('iframe[data-doc-figure-frame="svg"]') })
            .last();
        const svgTab = await openResourceTab(page, image);
        await svgTab.frameLocator("iframe").locator("svg rect").waitFor();
        assert.equal(await svgTab.locator("iframe").getAttribute("sandbox"), "");
        await svgTab.close();
        await image.locator("[data-resource-expand]").click();
        await expanded.locator(".resource-stage iframe").waitFor();
        const original = await expanded.boundingBox();
        await grip.press("Shift+ArrowDown");
        assert.equal((await expanded.boundingBox()).height, original.height + 40);
        await sidebar.click();
        assert.ok(await expanded.isVisible());
        await sidebar.click();
        await grip.press("Escape");
        await expanded.waitFor({ state: "detached" });
        const raster = page
            .locator("main .downloadable-resource")
            .filter({ has: page.getByRole("img", { name: "Portrait", exact: true }) })
            .last();
        const pngTab = await openResourceTab(page, raster);
        const photo = pngTab.locator("body > img");
        assert.deepEqual(
            await photo.evaluate(async (img) => {
                await img.decode();
                return [img.naturalWidth, img.naturalHeight];
            }),
            [180, 320],
        );
        await pngTab.close();
        await raster.locator("[data-resource-expand]").click();
        const handle = expanded.getByRole("button", { name: "Move preview" });
        const header = await handle.boundingBox();
        const picture = expanded.locator(".resource-stage img");
        await page.waitForFunction(() =>
            document
                .querySelector(".resource-image-preview")
                ?.style.getPropertyValue("--preview-width"),
        );
        const photoBox = await picture.boundingBox();
        const box = await expanded.boundingBox();
        assert.ok(Math.abs(box.width - photoBox.width) <= 3);
        assert.ok(Math.abs(box.height - header.height - photoBox.height) <= 4);
        const startX = box.x + 30;
        const startY = box.y + 16;
        await page.mouse.move(startX, startY);
        await page.mouse.down();
        await page.mouse.move(startX - 70, startY + 50, { steps: 4 });
        await page.mouse.up();
        assert.deepEqual(await expanded.boundingBox(), { ...box, x: box.x - 70, y: box.y + 50 });
        assert.equal(await expanded.locator("output").innerText(), "100%");
        await handle.press("ArrowRight");
        assert.equal((await expanded.boundingBox()).x, box.x - 60);
        if (product === "reader") {
            const desktop = page.viewportSize();
            await page.setViewportSize({ width: 360, height: 440 });
            const compact = await expanded.boundingBox();
            assert.ok(compact.x >= 8 && compact.x + compact.width <= 352);
            assert.ok(compact.y >= 8 && compact.y + compact.height <= 432);
            await page.setViewportSize(desktop);
        }
        await handle.press("Escape");
        await expanded.waitFor({ state: "detached" });
        if (product !== "editor") continue;
        const row = page.locator('.format-list-record[data-record-file="counter.html"]');
        const galleryTab = await openResourceTab(page, row);
        await galleryTab.frameLocator("iframe").getByRole("button", { name: "Count" }).waitFor();
        await galleryTab.close();
        await row.locator("[data-resource-expand]").click();
        await expanded.frameLocator("iframe").getByRole("button", { name: "Count" }).tap();
        assert.equal(await expanded.frameLocator("iframe").locator("output").innerText(), "1");
        await expanded.locator("[data-close]").click();
        await row.locator(".format-list-preview[inert]").waitFor();
        await page.goto(new URL("_files/file/portrait.png", url).href);
        const detailTab = await openResourceTab(page, page.locator(".res-file-page"));
        assert.equal(await detailTab.title(), "portrait.png");
        await detailTab.locator("img").evaluate((img) => img.decode());
        await detailTab.close();
    }
}
