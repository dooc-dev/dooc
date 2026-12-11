import assert from "node:assert/strict";

export async function testContinuousReading(page, mode) {
    const editor = mode === "editor";
    const sidebar = page.locator("#sidebar");
    const toggle = sidebar.getByRole("button", { name: "Continuous reading" });
    const pane = page.locator(editor ? ".preview-pane.active" : "main");
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    assert.equal(
        await sidebar
            .locator("#sidebar-display + #document-versions + #continuous-reading")
            .count(),
        1,
    );
    if (editor) assert.equal(await sidebar.locator("#continuous-reading ~ #nav-tools").count(), 1);
    assert.equal(
        await pane
            .locator('[data-font-picker], [data-theme-picker="document"], .pane-language')
            .count(),
        0,
    );
    await sidebar.locator("#sidebar-theme").click();
    await page.getByRole("menuitemradio", { name: "Dark", exact: true }).click();
    assert.equal(await (editor ? pane : page.locator("html")).getAttribute("data-theme"), "dark");

    if (mode !== "standalone") {
        const changeLanguage = async (language) => {
            if (editor) {
                await sidebar.locator(".pane-language").click();
                await page.locator(`#preview-language-menu [data-language="${language}"]`).click();
            } else await sidebar.locator(".reader-language select").selectOption(language);
        };
        await changeLanguage("jpn");
        await pane.locator("h1").filter({ hasText: "Translated guide" }).waitFor();
        await toggle.click();
        await pane
            .locator('.reading-section[data-reading-path="/guide/details"] h1')
            .filter({ hasText: "Translated details" })
            .waitFor();
        await toggle.click();
        await changeLanguage("eng");
        await pane
            .locator("h1")
            .filter({ hasText: /^Guide$/ })
            .waitFor();
    }
    if (editor) {
        await page.evaluate(() => {
            const auto = document.getElementById("opt-autosave");
            if (auto.checked) auto.click();
        });
        const source = page.locator("#cm .cm-content");
        await source.press("Control+End");
        await source.press("End");
        await page.keyboard.insertText("Draft kept while reading.");
    }
    await toggle.press("Space");
    const next = pane.locator('.reading-section[data-reading-path="/guide/details"]');
    const prev = pane.locator('.reading-section[data-reading-path="/"]');
    await next.waitFor({ state: "attached" });
    const primary = pane.locator("h1").filter({ hasText: /^Guide$/ });
    assert.equal(await primary.count(), 1);
    assert.ok(await primary.evaluate((h) => Math.abs(h.getBoundingClientRect().top) < 150));
    await next.evaluate((section) => {
        const scroller = section.closest(".preview-pane, main");
        scroller.scrollTop +=
            section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 350;
    });
    await next
        .locator("h1")
        .filter({ hasText: /^Details$/ })
        .waitFor();
    await pane.hover();
    await page.mouse.wheel(0, 500);
    await sidebar
        .locator("a[data-reading-current]")
        .filter({ hasText: "Details" })
        .waitFor({ state: "attached" });
    await prev.scrollIntoViewIfNeeded();
    await prev
        .locator("h1")
        .filter({ hasText: /^Home$/ })
        .waitFor();
    const ids = await pane.locator("h2[id]").evaluateAll((headings) => headings.map((h) => h.id));
    assert.equal(new Set(ids).size, ids.length);
    await prev.evaluate((el) => el.scrollIntoView({ block: "start" }));
    assert.deepEqual(
        await pane
            .locator(".reading-section")
            .evaluateAll((els) => els.map((e) => e.dataset.readingPath)),
        ["/", "/guide/details", "/index"],
    );
    if (editor)
        assert.match(await page.locator("#cm .cm-content").innerText(), /Draft kept while reading/);

    await toggle.click();
    await page.waitForFunction(() => !document.querySelector(".reading-neighbors"));
    if (!editor)
        await page.waitForFunction(() => document.querySelector("main h1")?.textContent === "Home");
    if (editor)
        assert.match(await page.locator("#cm .cm-content").innerText(), /Draft kept while reading/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("body.sidebar-closed").waitFor();
    assert.equal(await toggle.isVisible(), true);
    await toggle.click();
    await pane.locator(".reading-section").first().waitFor({ state: "attached" });
    if (!editor) {
        await page.reload();
        await page.locator('#continuous-reading[aria-pressed="true"]').waitFor();
        await pane.locator(".reading-section").first().waitFor({ state: "attached" });
    }
}
