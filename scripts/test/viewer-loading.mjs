import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openResourceTab } from "./interactive-preview.mjs";

export async function testViewerLoading(page, root, start, open) {
    const project = join(root, "viewer-loading");
    mkdirSync(project);
    const orbit = "dooc-docs/contents/catalog/lottie/orbit";
    copyFileSync(`${orbit}.lottie`, join(project, "scene.lottie"));
    writeFileSync(join(project, "dooc.yaml"), "document: {title: Loading, url: home.md}\n");
    writeFileSync(
        join(project, "home.md"),
        [
            "![Orbits](scene.lottie)",
            "## Details",
            `\`\`\`json\n${readFileSync(`${orbit}.json`, "utf8")}\n\`\`\``,
        ].join("\n\n"),
    );
    const url = await start("reader", "node", project);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.addInitScript(() => {
        localStorage.setItem("docs-preview:theme", "dark");
        const read = File.prototype.arrayBuffer;
        const gate = new Promise((resolve) => {
            window.readArchive = resolve;
        });
        File.prototype.arrayBuffer = async function () {
            if (this.name === "scene.lottie") await gate;
            return read.call(this);
        };
    });
    let resume;
    const gate = new Promise((resolve) => {
        resume = resolve;
    });
    const module = "**/assets/viewers/lottie.js";
    await page.route(module, async (route) => {
        await gate;
        await route.continue();
    });
    const pending = page.locator('main [data-preview-loading="lottie"]');
    const block = page.locator("main .codeblk[data-json-viewer=lottie]");
    const viewer = page.locator("main dooc-viewer-lottie:not(.inline-view *)");
    const metrics = (el) => {
        const style = getComputedStyle(el);
        return [
            el.offsetHeight,
            style.colorScheme,
            style.backgroundColor,
            getComputedStyle(el.firstElementChild, "::before").animationName,
        ];
    };
    let initial;
    let inlineHeight;
    try {
        await open(page, url, false);
        await block.locator('[data-preview-loading="inline"]').waitFor();
        await pending.getByRole("link", { name: "Orbits" }).waitFor();
        initial = await pending.evaluate(metrics);
        assert.ok(initial[0] > 400);
        assert.equal(initial[1], "dark");
        assert.notEqual(initial[2], "rgb(255, 255, 255)");
        assert.notEqual(initial[2], "rgba(0, 0, 0, 0)");
        assert.equal(initial[3], "none");
        inlineHeight = (await block.boundingBox()).height;
    } finally {
        resume();
    }
    const decoding = viewer.locator("output[data-preview-loading]");
    await decoding.waitFor();
    assert.deepEqual(await decoding.evaluate(metrics), initial);
    await page.evaluate(() => window.readArchive());
    await viewer.locator("canvas").waitFor();
    await block.locator("canvas").waitFor();
    assert.equal(await pending.count(), 0);
    assert.equal(await viewer.evaluate((el) => el.offsetHeight), initial[0]);
    assert.equal((await block.boundingBox()).height, inlineHeight);
    await page.unroute(module);
    const tab = await openResourceTab(
        page,
        page.locator(".downloadable-resource:has(dooc-viewer-lottie)").first(),
    );
    await tab.locator("dooc-viewer-lottie canvas").waitFor();
    assert.equal(await tab.locator("[data-preview-loading]").count(), 0);
    assert.ok(
        await tab.evaluate(() => document.body.scrollHeight <= innerHeight),
        "A short animation fits inside a separate tab including its padding",
    );
    await tab.close();
    await page.route(module, (route) => route.abort());
    await page.reload();
    await page
        .locator('main dooc-file-view[data-file="scene.lottie"][title]')
        .waitFor({ state: "attached" });
    await page.getByRole("link", { name: "Orbits", exact: true }).waitFor();
    await block.locator("pre").waitFor();
    assert.equal(await page.locator("main [data-preview-loading]").count(), 0);
}
