import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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
        await settings.selectOption(option);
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
    await drag(175, 650, 175, 310);
    assert.equal(await panel.isVisible(), false);
    assert.ok(await page.locator(".preview-pane").evaluate((el) => el.scrollTop > 0));
    await drag(300, 330, 95, 340);
    assert.equal(await preview.isVisible(), false);
    assert.equal((await panel.boundingBox()).height, 844);
    await editor.press("Control+End");
    await page.keyboard.insertText("Unsaved observation");
    await drag(85, 350, 310, 353);
    assert.equal(await panel.isVisible(), false);
    await preview.getByText("Unsaved observation").first().waitFor();
    await edit.click();
    assert.ok((await editor.innerText()).includes("Unsaved observation"));
    assert.equal(page.url(), url);
    await choose("split");
    await handle.press("Home");
    await handle.press("ArrowUp");
    assert.equal(
        (await panel.boundingBox()).height,
        (await page.locator("#phead").boundingBox()).height + 20,
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('#resize[aria-orientation="vertical"]').waitFor();
    const size = (await panel.boundingBox()).width;
    const theme = await page.locator('.pane-actions [data-theme-picker="document"]').boundingBox();
    const button = await edit.boundingBox();
    assert.ok(button.x + button.width <= theme.x);
    await read.click();
    assert.equal(await panel.isVisible(), false);
    await edit.click();
    assert.equal(await preview.isVisible(), false);
    assert.ok((await panel.boundingBox()).width > size);
    assert.equal(await edit.getAttribute("aria-pressed"), "true");
    await page.reload();
    await page.locator('body[data-editor-page="edit"] #cm .cm-content').waitFor();
    assert.equal(await preview.isVisible(), false);
    await choose("split");
    assert.ok(Math.abs((await panel.boundingBox()).width - size) <= 1);
    await session.detach();
}
