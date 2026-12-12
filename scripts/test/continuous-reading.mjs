import assert from "node:assert/strict";
import { primaryArticle } from "./reading-surface.mjs";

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
    const collapse = async (toggle) => {
        while ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
    };
    await collapse(branch);
    const article = page.locator(primaryArticle);
    const currentPage = async (path) => {
        await page.waitForFunction((path) => document.body.dataset.documentPath === path, path);
        const url = new URL(page.url());
        assert.equal(mode === "standalone" ? url.hash.slice(1) : url.pathname, path);
        if (mode !== "standalone") assert.equal(url.searchParams.get("lang"), "eng");
    };
    const selectedRow = async (row, kind = "page") => {
        await row.locator(`a.cur[aria-current="${kind}"]`).waitFor();
        assert.equal(await sidebar.locator("a.cur").count(), 1);
        assert.equal(await sidebar.locator("a[aria-current]").count(), 1);
    };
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
    const paragraph = await next.locator("article p").first().elementHandle();
    const focus = await page.evaluateHandle(() => document.activeElement);
    await paragraph.evaluate((element) => {
        document.addEventListener(
            "docs:before-reading-move",
            () => {
                window.beforeTurn = element.getBoundingClientRect().top;
            },
            { capture: true, once: true },
        );
    });
    await pane.hover();
    await page.mouse.wheel(0, 500);
    if (editor) {
        await page.waitForFunction(() => !!window.releaseReadingSource);
        await currentPage("/guide");
        await selectedRow(guide);
        await page.evaluate(() => {
            window.holdReadingSource = false;
            window.releaseReadingSource();
            delete window.releaseReadingSource;
        });
    }
    await currentPage("/guide/details");
    await selectedRow(guide, "location");
    assert.equal(await branch.getAttribute("aria-expanded"), "false");
    const shift = await paragraph.evaluate(
        (el) => el.getBoundingClientRect().top - window.beforeTurn,
    );
    assert.ok(Math.abs(shift) < 3, `Page turn moved the preview by ${shift}px`);
    assert.equal(
        await paragraph.evaluate((el) => el.isConnected && !el.closest(".reading-section")),
        true,
    );
    assert.equal(await focus.evaluate((el) => el === document.activeElement), true);
    assert.equal(await untouched.evaluate((el) => el.isConnected), true);
    assert.equal(await page.evaluate(() => history.length), historyLength);
    await pane
        .locator(":scope > :is(.pane-actions, .page-actions) .toc-current")
        .filter({ hasText: /^Details$/ })
        .waitFor();
    if (editor) {
        assert.match(await page.locator("#cm .cm-content").innerText(), /Details paragraph/);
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
    const detailsRow = sidebar.locator('[data-reading-path="/guide/details"] > .nav-row');
    await selectedRow(detailsRow);
    const detailsBranch = detailsRow.locator(".nav-tree-toggle");
    await collapse(detailsBranch);
    await readInPreview();
    const exampleRow = sidebar
        .locator(".nav-row")
        .filter({ has: page.getByText("Example", { exact: true }) });
    const examplePath = await exampleRow.evaluate(
        (row) => row.closest("[data-reading-path]").dataset.readingPath,
    );
    const example = pane.locator(`.reading-section[data-reading-path="${examplePath}"]`);
    await example.evaluate((section) => section.scrollIntoView({ block: "start" }));
    await currentPage(examplePath);
    await selectedRow(detailsRow, "location");
    assert.equal(await detailsBranch.getAttribute("aria-expanded"), "false");
    await collapse(branch);
    await selectedRow(guide, "location");
    await branch.click();
    await selectedRow(detailsRow, "location");
    await detailsBranch.click();
    await selectedRow(exampleRow);
    const rootToggle = sidebar.locator("[data-nav-root-toggle]");
    await collapse(rootToggle);
    await selectedRow(sidebar.locator("#sidebar-head"), "location");
    await rootToggle.click();
    await selectedRow(guide, "location");
    await readInPreview();
    await prev.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await currentPage("/");
    await selectedRow(sidebar.locator("#sidebar-head"));
    const guideSection = pane.locator('.reading-section[data-reading-path="/guide"]');
    await readInPreview();
    await guideSection.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await currentPage("/guide");
    await selectedRow(guide);
    const ids = await pane.locator("h2[id]").evaluateAll((headings) => headings.map((h) => h.id));
    assert.equal(new Set(ids).size, ids.length);
    if (editor) {
        assert.match(await page.locator("#cm .cm-content").innerText(), /Guide paragraph/);
        assert.equal(await page.locator("#save").getAttribute("data-state"), "pending");
        await page.locator("#cm .cm-content").press("Control+End");
        assert.match(await page.locator("#cm .cm-content").innerText(), /Draft kept while reading/);
    }
    assert.deepEqual(
        await pane
            .locator(".reading-section")
            .evaluateAll((els) => els.map((e) => e.dataset.readingPath)),
        ["/", "/guide/details", examplePath, "/index"],
    );

    const divider = pane.locator(".reading-divider").first();
    assert.equal(await pane.locator('.reading-divider[aria-hidden="true"]').count(), 4);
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
    const active = await article.elementHandle();
    const top = await active.evaluate((el) => el.getBoundingClientRect().top);
    await toggle.press("Space");
    const compactIcon = await verifyMode("compact", "Joined pages (compact)");
    assert.notEqual(compactIcon, joinedIcon);
    assert.ok(await active.evaluate((el) => el.isConnected), "Reuse the loaded chapter");
    assert.ok(Math.abs((await active.evaluate((el) => el.getBoundingClientRect().top)) - top) < 3);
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
        await currentPage("/guide");
        assert.equal(await page.locator("dialog[open]").count(), 0);
    }
    if (!editor) {
        await readInPreview();
        await next.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await currentPage("/guide/details");
    }
    await toggle.click();
    const separateIcon = await verifyMode("separate", "Single page");
    assert.equal(new Set([joinedIcon, compactIcon, separateIcon]).size, 3);
    await page.waitForFunction(() => !document.querySelector(".reading-neighbors"));
    await currentPage(editor ? "/guide" : "/guide/details");
    if (!editor) {
        await selectedRow(guide, "location");
        assert.equal(await article.locator("h1").innerText(), "Details");
        assert.equal(await page.evaluate(() => history.length), historyLength);
        // A page-relative command starts from the actual child represented by the closed row.
        await article.locator("p").first().click();
        await page.keyboard.down("Space");
        await page.keyboard.press("ArrowLeft");
        await page.keyboard.up("Space");
        await currentPage("/guide");
        await page.goBack();
        await currentPage("/guide/details");
        await page.reload();
        await currentPage("/guide/details");
        await article
            .locator("h1")
            .filter({ hasText: /^Details$/ })
            .waitFor();
    }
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
