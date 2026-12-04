import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function testInteractivePreview(page, root, start, open, buildBundle) {
    const project = join(root, "interactive-preview");
    mkdirSync(project);
    writeFileSync(join(project, "dooc.yaml"), "document: {title: Guide, url: guide.md}\n");
    writeFileSync(
        join(project, "guide.md"),
        "![Counter](counter.html)\n\n![](format/html?view=list)\n",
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
    const exported = join(root, "interactive-preview.html");
    writeFileSync(exported, (await buildBundle(project, { format: "html" })).data);
    for (const product of ["editor", "reader", "publication"]) {
        const url =
            product === "publication"
                ? pathToFileURL(exported).href
                : await start(product, "node", project);
        await open(page, url, product === "editor");
        const widget = page.locator("main article .downloadable-resource").first();
        const frame = widget.frameLocator('iframe[data-doc-figure-frame="html"]');
        const trigger = widget.locator("[data-resource-expand]");
        await frame.getByRole("textbox").fill("Before expanding");
        await frame.getByRole("button", { name: "Count" }).click();
        await trigger.click();
        const expanded = page.locator(".resource-modal:visible");
        const live = expanded.frameLocator("iframe");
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
        if (product !== "editor") continue;
        const row = page.locator('.format-list-record[data-record-file="counter.html"]');
        await row.locator("[data-resource-expand]").click();
        await expanded.frameLocator("iframe").getByRole("button", { name: "Count" }).tap();
        assert.equal(await expanded.frameLocator("iframe").locator("output").innerText(), "1");
        await expanded.locator("[data-close]").click();
        await row.locator(".format-list-preview[inert]").waitFor();
    }
}
