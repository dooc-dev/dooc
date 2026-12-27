import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function checkViewerSize(viewer) {
    const measure = () =>
        viewer.evaluate((el) => {
            const { width, height, top } = el.getBoundingClientRect();
            const frame = el.closest(".downloadable-resource, .codeblk") ?? el;
            const next = frame.nextElementSibling;
            return { width, height, next: next && next.getBoundingClientRect().top - top };
        });
    const original = await measure();
    assert.ok(original.width > 0 && original.height > 0);
    return async () => assert.deepEqual(await measure(), original, String(viewer));
}

export async function openResourceTab(page, resource) {
    const action = resource.locator("[data-resource-open-tab]").first();
    await action.waitFor({ state: "visible" });
    const [tab] = await Promise.all([page.context().waitForEvent("page"), action.click()]);
    assert.equal(await tab.evaluate(() => window.opener === null), true);
    assert.equal(await tab.locator("main, #sidebar, .resource-download-tools:visible").count(), 0);
    return tab;
}

async function pngImage(page, width, height) {
    const data = await page.evaluate(
        ([width, height]) => {
            const image = document.createElement("canvas");
            image.width = width;
            image.height = height;
            const context = image.getContext("2d");
            context.fillStyle = "teal";
            context.fillRect(0, 0, width, height);
            return image.toDataURL().split(",")[1];
        },
        [width, height],
    );
    return Buffer.from(data, "base64");
}

export async function testLiveImageTabs(page, root, start, open) {
    const project = join(root, "image-tabs");
    mkdirSync(join(project, "assets"), { recursive: true });
    const manifest = "document: {title: Images, url: guide.md}\n";
    const svg = (color) =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="${color}"/></svg>`;
    const vector = join(project, "assets/plot.svg");
    const photo = join(project, "assets/photo.png");
    writeFileSync(join(project, "dooc.yaml"), manifest);
    writeFileSync(
        join(project, "guide.md"),
        "![Plot](assets/plot.svg)\n\n![Photo](assets/photo.png)\n",
    );
    writeFileSync(vector, svg("teal"));
    writeFileSync(photo, await pngImage(page, 80, 60));
    const reader = await page.context().newPage();
    await open(page, await start("editor", "node", project));
    await open(reader, await start("reader", "node", project), false);
    const resource = (page, file) =>
        page.locator(`main .downloadable-resource:has([data-resource-open-tab="${file}"])`).first();
    const plotTab = await openResourceTab(page, resource(page, "assets/plot.svg"));
    const photoTab = await openResourceTab(reader, resource(reader, "assets/photo.png"));
    const plot = plotTab.frameLocator("iframe");
    await plot.locator('rect[fill="teal"]').waitFor();
    await photoTab.waitForFunction(() => document.querySelector("img")?.naturalWidth === 80);
    await reader.evaluate(() => {
        const registry = window.__doocConnections;
        const transport = registry?.items.get(registry.active) ?? window;
        const fetch = transport.fetch.bind(transport);
        window.photoReads = 0;
        transport.fetch = async (input, init) => {
            const url = new URL(input, location.href);
            if (
                !init?.signal ||
                url.pathname !== "/api/viewer-file" ||
                url.searchParams.get("file") !== "assets/photo.png"
            )
                return fetch(input, init);
            window.photoReads++;
            window.lastPhoto = init.signal;
            const response = await fetch(input, init);
            // Duplicate file notifications can cancel a request before its response arrives.
            if (!window.releasePhoto && !init.signal.aborted) {
                window.firstPhoto = init.signal;
                await new Promise((resolve) => {
                    window.releasePhoto = resolve;
                });
            }
            return response;
        };
    });
    await plot.locator("rect").evaluate((rect) => rect.setAttribute("data-original", ""));
    // Hold the first live response until the second save has already reached the tab.
    writeFileSync(photo, await pngImage(page, 100, 50));
    await reader.waitForFunction(() => !!window.releasePhoto);
    writeFileSync(photo, await pngImage(page, 120, 40));
    await photoTab.waitForFunction(() => document.querySelector("img")?.naturalWidth === 120);
    await reader.evaluate(() => window.releasePhoto());
    assert.equal(await reader.evaluate(() => window.firstPhoto.aborted), true);
    assert.equal(await photoTab.locator("article").getAttribute("aria-label"), "Photo");
    assert.equal(await plot.locator("rect").getAttribute("data-original"), "");
    await photoTab.close();
    // A watcher can still request the file while the tab is closing.
    const reads = await reader.evaluate(() => window.photoReads);
    assert.equal(await reader.evaluate(() => window.lastPhoto.aborted), true);
    writeFileSync(photo, await pngImage(page, 60, 90));
    await reader.waitForFunction(
        () => document.querySelector("main article img")?.naturalWidth === 60,
    );
    assert.equal(await reader.evaluate(() => window.photoReads), reads);
    await reader.close();
    writeFileSync(vector, svg("orange"));
    await plot.locator('rect[fill="orange"]').waitFor({ timeout: 8000 });
    assert.equal(await plotTab.locator("iframe").getAttribute("sandbox"), "");

    // A second workspace can have an image at the same path, edited outside dooc.
    await page.evaluate(
        async ({ manifest, image }) => {
            const root = await navigator.storage.getDirectory();
            const folder = await root.getDirectoryHandle("images", { create: true });
            const assets = await folder.getDirectoryHandle("assets", { create: true });
            for (const [directory, name, data] of [
                [folder, "dooc.yaml", manifest],
                [folder, "guide.md", "![Browser plot](assets/plot.svg)\n"],
                [assets, "plot.svg", image],
            ]) {
                const file = await directory.getFileHandle(name, { create: true });
                const output = await file.createWritable();
                await output.write(data);
                await output.close();
            }
            window.showDirectoryPicker = async () => folder;
        },
        { manifest, image: svg("blue") },
    );
    await page.locator("#editor-open-workspace").click();
    await page.getByRole("button", { name: "Choose folder", exact: true }).click();
    await page.locator("#cm .cm-content").filter({ hasText: "Browser plot" }).waitFor();
    const folderTab = await openResourceTab(page, resource(page, "assets/plot.svg"));
    const folderPlot = folderTab.frameLocator("iframe");
    await folderPlot.locator('rect[fill="blue"]').waitFor();
    await page.evaluate(async (image) => {
        const folder = await window.showDirectoryPicker();
        const assets = await folder.getDirectoryHandle("assets");
        const output = await (await assets.getFileHandle("plot.svg")).createWritable();
        await output.write(image);
        await output.close();
    }, svg("gold"));
    await folderPlot.locator('rect[fill="gold"]').waitFor({ timeout: 8000 });
    writeFileSync(vector, svg("green"));
    await plot.locator('rect[fill="green"]').waitFor({ timeout: 8000 });
    assert.equal(await folderPlot.locator("rect").getAttribute("fill"), "gold");
    await folderTab.close();
    await plotTab.close();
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
    writeFileSync(join(project, "portrait.png"), await pngImage(page, 180, 320));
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
        const photo = pngTab.locator("img");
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
