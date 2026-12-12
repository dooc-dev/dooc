import assert from "node:assert/strict";

export async function testContinuousReading(page, mode) {
    const editor = mode === "editor";
    const sidebar = page.locator("#sidebar");
    const toggle = sidebar.locator("#sidebar-display > #sidebar-font + #continuous-reading");
    const pane = page.locator(editor ? ".preview-pane.active" : "main");
    const readInPreview = async () => {
        await pane.hover();
        await page.mouse.wheel(0, 1);
    };
    const verifyMode = async (value, label) => {
        await sidebar
            .locator(`#continuous-reading[data-reading-mode="${value}"][aria-label="${label}"]`)
            .waitFor();
        assert.equal(await toggle.innerText(), "");
        return toggle.locator("svg").innerHTML();
    };
    const joinedIcon = await verifyMode("joined", "Joined pages");
    const fontBox = await sidebar.locator("#sidebar-font").boundingBox();
    const modeBox = await toggle.boundingBox();
    assert.equal(modeBox.y, fontBox.y);
    assert.ok(modeBox.x >= fontBox.x + fontBox.width);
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
        await pane
            .locator('.reading-section[data-reading-path="/guide/details"] h1')
            .filter({ hasText: "Translated details" })
            .waitFor();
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
    const next = pane.locator('.reading-section[data-reading-path="/guide/details"]');
    const prev = pane.locator('.reading-section[data-reading-path="/"]');
    const guide = sidebar.locator('.nav-item[data-reading-path="/guide"] > .nav-row');
    const branch = guide.locator(".nav-tree-toggle");
    if ((await branch.getAttribute("aria-expanded")) === "true") await branch.click();
    const activeSource = (path) =>
        page.waitForFunction((path) => document.body.dataset.documentPath === path, path);
    const historyLength = await page.evaluate(() => history.length);
    const untouched = await pane
        .locator('.reading-section[data-reading-path="/index"]')
        .elementHandle();
    if (editor)
        await page.evaluate(() => {
            const registry = window.__doocConnections;
            const connection = registry.items.get(registry.active);
            const fetch = connection.fetch.bind(connection);
            window.holdReadingSource = true;
            connection.fetch = async (...args) => {
                const response = await fetch(...args);
                const url = new URL(args[0], location.href);
                if (
                    window.holdReadingSource &&
                    url.pathname === "/api/page" &&
                    url.searchParams.get("route") === "/guide/details"
                )
                    await new Promise((resolve) => {
                        window.releaseReadingSource = resolve;
                    });
                return response;
            };
        });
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
    await guide.locator('a[data-reading-current][aria-current="location"]').waitFor();
    assert.equal(await branch.getAttribute("aria-expanded"), "false");
    if (editor) {
        await page.waitForFunction(() => !!window.releaseReadingSource);
        const paragraph = await next.locator("article p").first().elementHandle();
        const focus = await page.evaluateHandle(() => document.activeElement);
        const before = await next
            .locator("article")
            .evaluate((el) => el.getBoundingClientRect().top);
        await page.evaluate(() => {
            window.holdReadingSource = false;
            window.releaseReadingSource();
            delete window.releaseReadingSource;
        });
        await activeSource("/guide/details");
        const after = await pane
            .locator(":scope > .preview-content article")
            .evaluate((el) => el.getBoundingClientRect().top);
        assert.ok(
            Math.abs(after - before) < 3,
            `Source activation moved the preview by ${after - before}px`,
        );
        assert.match(await page.locator("#cm .cm-content").innerText(), /Details paragraph/);
        await pane
            .locator(":scope > .pane-actions .toc-current")
            .filter({ hasText: /^Details$/ })
            .waitFor();
        assert.equal(await untouched.evaluate((el) => el.isConnected), true);
        assert.equal(await paragraph.evaluate((el) => !!el.closest(".preview-content")), true);
        assert.equal(await focus.evaluate((el) => el === document.activeElement), true);
        assert.equal(await page.evaluate(() => history.length), historyLength);
        assert.equal(await branch.getAttribute("aria-expanded"), "false");
        const sourceTop = await page.locator("#cm .cm-scroller").evaluate((el) => el.scrollTop);
        await pane
            .locator(":scope > .preview-content article p")
            .nth(32)
            .evaluate((el) => el.scrollIntoView({ block: "start" }));
        await page.waitForFunction(
            (top) => document.querySelector("#cm .cm-scroller").scrollTop > top + 40,
            sourceTop,
        );
    }
    await branch.click();
    await sidebar.locator("a[data-reading-current]").filter({ hasText: "Details" }).waitFor();
    await branch.click();
    await guide.locator("a[data-reading-current]").waitFor();
    const rootToggle = sidebar.locator("[data-nav-root-toggle]");
    while ((await rootToggle.getAttribute("aria-expanded")) === "true") await rootToggle.click();
    await sidebar.locator("#site-title[data-reading-current]").waitFor();
    await rootToggle.click();
    await guide.locator("a[data-reading-current]").waitFor();
    await readInPreview();
    await prev.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await pane
        .locator("h1")
        .filter({ hasText: /^Home$/ })
        .waitFor();
    const ids = await pane.locator("h2[id]").evaluateAll((headings) => headings.map((h) => h.id));
    assert.equal(new Set(ids).size, ids.length);
    if (!editor)
        await prev.evaluate((el) => {
            el.scrollIntoView({ block: "start" });
            el.closest(".preview-pane, main").scrollTop += 180;
        });
    if (editor) {
        await activeSource("/");
        const guideSection = pane.locator('.reading-section[data-reading-path="/guide"]');
        await guideSection.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await activeSource("/guide");
        assert.match(await page.locator("#cm .cm-content").innerText(), /Guide paragraph/);
        assert.equal(await page.locator("#save").getAttribute("data-state"), "pending");
        // Inspect the actual restored editor document, including text below the visual viewport.
        await page.locator("#cm .cm-content").press("Control+End");
        assert.match(await page.locator("#cm .cm-content").innerText(), /Draft kept while reading/);
    }
    assert.deepEqual(
        await pane
            .locator(".reading-section")
            .evaluateAll((els) => els.map((e) => e.dataset.readingPath)),
        ["/", "/guide/details", "/index"],
    );

    const divider = pane.locator(".reading-divider").first();
    assert.equal(await pane.locator('.reading-divider[aria-hidden="true"]').count(), 3);
    assert.equal(await pane.locator(".reading-before > .reading-divider:last-child").count(), 1);
    assert.equal(await pane.locator(".reading-before > .reading-divider:first-child").count(), 0);
    assert.equal(await pane.locator(".reading-after > .reading-divider:first-child").count(), 1);
    assert.equal(await pane.locator(".reading-after > .reading-divider:last-child").count(), 0);
    const pageGap = () =>
        divider.evaluate((el) => {
            const previous = el.previousElementSibling.querySelector("article");
            const next = el.parentElement.nextElementSibling;
            const article = next.matches("article") ? next : next.querySelector("article");
            return article.getBoundingClientRect().top - previous.getBoundingClientRect().bottom;
        });
    const joinedGap = await pageGap();
    const boundary = () =>
        divider.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const parent = el.parentElement.getBoundingClientRect();
            const style = getComputedStyle(el);
            return {
                width: rect.width,
                centered: Math.abs(rect.left + rect.right - parent.left - parent.right) < 2,
                gap: parseFloat(style.marginTop),
                rule: style.borderTopWidth,
                edges: [style.borderInlineStartWidth, style.borderInlineEndWidth],
                strokes: ["::before", "::after"].map((side) => {
                    const stroke = getComputedStyle(el, side);
                    return { width: parseFloat(stroke.width), weight: stroke.borderTopWidth };
                }),
            };
        });
    const full = await boundary();
    assert.equal(full.rule, "1px");
    assert.ok(full.centered);
    assert.ok(full.gap >= 20);
    const article = await (editor ? primary : prev.locator("article")).elementHandle();
    const top = await article.evaluate((el) => el.getBoundingClientRect().top);
    await toggle.press("Space");
    const compactIcon = await verifyMode("compact", "Joined pages (compact)");
    assert.notEqual(compactIcon, joinedIcon);
    assert.ok(await article.evaluate((el) => el.isConnected), "Reuse the loaded chapter");
    assert.ok(Math.abs((await article.evaluate((el) => el.getBoundingClientRect().top)) - top) < 3);
    assert.ok((await pageGap()) < joinedGap, "Compact mode reduces the gap between articles");
    const short = await boundary();
    assert.equal(short.rule, "0px");
    assert.deepEqual(short.edges, ["2px", "2px"]);
    assert.ok(short.centered);
    assert.equal(short.width, full.width);
    assert.ok(
        short.strokes.every(
            ({ width, weight }) => weight === "2px" && width > 0 && width < short.width / 4,
        ),
    );
    assert.ok(short.gap < full.gap);
    if (editor) {
        await readInPreview();
        await page.evaluate(() => {
            window.holdReadingSource = true;
        });
        await next.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await page.waitForFunction(() => !!window.releaseReadingSource);
        await primary.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await guide.locator("a.cur").waitFor();
        await page.evaluate(async () => {
            window.holdReadingSource = false;
            window.releaseReadingSource();
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        });
        await activeSource("/guide");
        assert.equal(await page.locator("dialog[open]").count(), 0);
    }
    await toggle.click();
    const separateIcon = await verifyMode("separate", "Single page");
    assert.equal(new Set([joinedIcon, compactIcon, separateIcon]).size, 3);
    await page.waitForFunction(() => !document.querySelector(".reading-neighbors"));
    if (!editor)
        await page.waitForFunction(() => document.querySelector("main h1")?.textContent === "Home");
    if (editor) {
        await page.locator("#cm .cm-content").press("Control+End");
        assert.match(await page.locator("#cm .cm-content").innerText(), /Draft kept while reading/);
        await page.locator("#save").click();
        await page.locator('#save[data-state="saved"]').waitFor();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("body.sidebar-closed").waitFor();
    assert.equal(await toggle.isVisible(), true);
    await toggle.click();
    await verifyMode("joined", "Joined pages");
    await pane.locator(".reading-section").first().waitFor({ state: "attached" });
    if (!editor) {
        await toggle.click();
        await page.reload();
        await verifyMode("compact", "Joined pages (compact)");
        await pane.locator(".reading-section").first().waitFor({ state: "attached" });
        await toggle.press("Enter");
        await page.reload();
        await verifyMode("separate", "Single page");
        assert.equal(await pane.locator(".reading-divider").count(), 0);
    }
    if (mode === "reader") {
        for (const [legacy, value, label] of [
            ["0", "separate", "分離表示"],
            ["1", "joined", "連結表示"],
        ]) {
            await page.evaluate((saved) => {
                localStorage.setItem("docs:ui-language", "jpn");
                localStorage.setItem("docs:continuous-reading", saved);
            }, legacy);
            await page.reload();
            await verifyMode(value, label);
        }
        await toggle.click();
        await verifyMode("compact", "連結表示（余白を圧縮）");
    }
}
