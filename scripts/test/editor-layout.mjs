import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function toggleSplitView(page) {
    const split = page.locator("#gearmenu #split-preview");
    if (!(await split.isVisible())) await page.locator("#gear > button").click();
    await split.click();
    assert.equal(await split.isVisible(), false);
}

export async function testEditorLayout(page, root, start, open) {
    const project = join(root, "editor-layout");
    mkdirSync(project);
    writeFileSync(join(project, "dooc.yaml"), "document: { title: Field notes, url: guide.md }\n");
    writeFileSync(
        join(project, "guide.md"),
        `# Field notes\n\n${"A paragraph for scrolling.\n\n".repeat(40)}`,
    );
    await page.addInitScript(() => localStorage.setItem("docs-edit:autosave", "0"));
    const url = await start("editor", "node", project);
    await open(page, url);
    const session = await page.context().newCDPSession(page);
    const drag = async (x, y, toX, toY) => {
        const send = (type, touchPoints) =>
            session.send("Input.dispatchTouchEvent", { type, touchPoints });
        await send("touchStart", [{ x, y }]);
        for (let i = 1; i <= 8; i++)
            await send("touchMove", [{ x: x + ((toX - x) * i) / 8, y: y + ((toY - y) * i) / 8 }]);
        await send("touchEnd", []);
    };
    const panel = page.locator("#panel");
    const toolbar = page.locator("#editor-page-actions");
    const preview = page.locator("main.editor-workspace");
    const editor = page.locator("#cm .cm-content");
    const gear = page.locator("#gear > button");
    const handle = page.locator("#resize");
    const edit = page.locator('[data-editor-view="edit"]:visible').first();
    const read = page.locator('[data-editor-view="read"]:visible').first();
    const settings = page.locator("#editor-layout");
    const choose = async (option) => {
        await gear.click();
        const menu = await page.locator("#gearmenu").boundingBox();
        assert.ok(menu.y >= 0 && menu.y + menu.height <= page.viewportSize().height + 1);
        await settings.click();
        assert.equal(await settings.evaluate((el) => getComputedStyle(el).display), "flex");
        await settings.locator("option:checked").waitFor();
        await page.keyboard.press("Escape");
        assert.ok(await settings.isVisible(), "Escape closes only the inner dropdown");
        assert.ok(await settings.evaluate((el) => el === document.activeElement));
        await settings.click();
        await settings.locator(`option[value="${option}"]`).click();
    };
    const pull = async (toY) => {
        const box = await handle.boundingBox();
        await drag(box.x + box.width / 2, box.y + box.height / 2, box.x + box.width / 2, toY);
    };
    assert.equal((await panel.boundingBox()).height, 422);
    assert.equal(await handle.getAttribute("aria-orientation"), "horizontal");
    await pull(2);
    assert.equal((await panel.boundingBox()).height, 844);
    assert.equal(await preview.isVisible(), false);
    await pull(840);
    assert.equal(
        (await panel.boundingBox()).height,
        (await page.locator("#phead").boundingBox()).height,
    );
    assert.equal(await editor.isVisible(), false);
    await page.reload();
    await handle.waitFor();
    await page.locator('body[data-editor-height="collapsed"]').waitFor();
    assert.equal(await editor.isVisible(), false);
    await handle.press("End");
    assert.equal((await panel.boundingBox()).height, 844);
    await choose("pages");
    assert.equal(await panel.isVisible(), false);
    assert.equal((await preview.boundingBox()).height, 844);
    await toolbar.evaluate((element) => {
        window.layoutToolbar = element;
    });
    const readPosition = await toolbar.boundingBox();
    assert.equal(await preview.locator("#editor-page-actions").count(), 1);
    assert.equal(await toolbar.locator("[data-theme-picker]").count(), 0);
    const display = page.locator("#sidebar-display");
    const collapsedWidth = (await display.boundingBox()).width;
    assert(collapsedWidth <= 52);
    assert(await display.locator(".pane-language").isVisible());
    await display.tap();
    assert.equal(await page.locator("#fm-lang-picker").isVisible(), false);
    await display.locator("#sidebar-theme").tap();
    await page.locator("#theme-picker").waitFor();
    await page.locator("#theme-picker [aria-checked=true]").tap();
    await page.waitForFunction(
        (width) =>
            document.getElementById("sidebar-display").getBoundingClientRect().width === width,
        collapsedWidth,
    );
    assert.equal(await page.locator("#sidebar-toggle").getAttribute("aria-expanded"), "false");
    await drag(175, 650, 175, 310);
    assert.equal(await panel.isVisible(), false);
    assert.ok(await page.locator(".preview-pane").evaluate((el) => el.scrollTop > 0));
    await drag(300, 330, 95, 340);
    assert.equal(await preview.isVisible(), false);
    assert.equal((await panel.boundingBox()).height, 844);
    assert.equal(await page.locator("#phead #editor-page-actions").count(), 1);
    assert.equal(await toolbar.evaluate((el) => el === window.layoutToolbar), true);
    assert.equal(await page.locator(".read-edit-switch").count(), 1);
    assert.equal(await toolbar.locator("[data-theme-picker]").count(), 0);
    assert.ok(Math.abs((await toolbar.boundingBox()).x - readPosition.x) <= 2);
    for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const head = await page.locator("#phead").boundingBox();
        assert.ok(head.height <= 40, "Editing has one header row");
        const controls = await page
            .locator("#editor-open-workspace, #save, #gear > button, #editor-page-actions button")
            .evaluateAll((nodes) =>
                nodes.map((el) => {
                    const r = el.getBoundingClientRect();
                    return { left: r.left, right: r.right, mid: r.top + r.height / 2 };
                }),
            );
        assert.ok(
            controls.every(
                (c) =>
                    c.left >= head.x &&
                    c.right <= head.x + head.width + 1 &&
                    Math.abs(c.mid - (head.y + head.height / 2)) <= 2,
            ),
        );
        assert.ok(controls.slice(1).every((c, i) => c.left >= controls[i].right - 1));
    }
    await gear.click();
    assert.ok(await page.locator("#editor-header-actions > #save").isVisible());
    assert.equal(await page.locator("#validate, .cm-textfile-validate").count(), 0);
    assert.ok(await page.locator("#opt-autovalidate").isVisible());
    const chat = page.locator("#editor-llm");
    assert.equal(await page.locator("#opt-llm").isChecked(), false);
    assert.equal(await chat.boundingBox(), null);
    await gear.click();
    await editor.press("Control+End");
    await page.keyboard.insertText("Unsaved observation");
    await drag(85, 350, 310, 353);
    assert.equal(await panel.isVisible(), false);
    await preview.getByText("Unsaved observation").first().waitFor();
    await edit.click();
    assert.ok((await editor.innerText()).includes("Unsaved observation"));
    assert.equal(page.url(), url);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('#resize[aria-orientation="vertical"]').waitFor();
    assert.equal(await read.count(), 0);
    assert.equal(await chat.boundingBox(), null);
    await gear.click();
    await page.locator("#opt-llm").check();
    await gear.click();
    assert.ok(await chat.isVisible());
    assert.equal(await edit.count(), 0);
    assert.equal(await preview.isVisible(), true);
    assert.equal(await panel.isVisible(), true);
    await gear.click();
    assert.equal(await settings.isVisible(), false);
    await gear.click();
    await page.reload();
    await editor.waitFor();
    assert.equal(await toolbar.isVisible(), false);
    await page.setViewportSize({ width: 820, height: 844 });
    await page.locator('body[data-editor-page="edit"] #phead #editor-page-actions').waitFor();
    assert.equal(await preview.isVisible(), false);
    await read.click();
    assert.equal(await panel.isVisible(), false);
    await edit.click();
    assert.equal(await preview.isVisible(), false);
    assert.equal(await edit.getAttribute("aria-pressed"), "true");
    await choose("split");
    await handle.press("Home");
    await handle.press("ArrowUp");
    assert.equal(
        (await panel.boundingBox()).height,
        (await page.locator("#phead").boundingBox()).height + 20,
    );
    await session.detach();
}
