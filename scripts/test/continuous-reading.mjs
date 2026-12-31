import assert from "node:assert/strict";
import { primaryArticle } from "./reading-surface.mjs";

async function testLateLayout(article) {
    // The editor redraws a followed chapter shortly after switching its source; measure the
    // settled blocks, not ones that are about to be replaced.
    await article.evaluate(async (current) => {
        const pane = current.closest(".preview-pane");
        if (!pane) return;
        await new Promise((resolve) => {
            const observer = new MutationObserver(() => {
                clearTimeout(timer);
                timer = setTimeout(done, 500);
            });
            const done = () => {
                observer.disconnect();
                resolve();
            };
            let timer = setTimeout(done, 500);
            observer.observe(pane, { childList: true, subtree: true });
        });
    });
    const shifts = await article.evaluate(async (current) => {
        const scroller = current.closest(".preview-pane, main");
        const previous = scroller.querySelector(".reading-before .reading-section article");
        const paragraph = current.querySelectorAll("p")[12];
        const top = () => paragraph.getBoundingClientRect().top;
        const settle = async () => {
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
        };
        const start = scroller.scrollTop;
        // Simulate a browser without native scroll anchoring and a delayed embedded file.
        const native = scroller.style.overflowAnchor;
        scroller.style.overflowAnchor = "none";
        const card = document.createElement("div");
        card.className = "reading-placeholder";
        previous.append(card);
        await settle();
        scroller.scrollTop += top() - scroller.getBoundingClientRect().top - 105;
        await settle();
        const measure = async (change, scroll = 0) => {
            const before = top();
            change();
            if (scroll) scroller.scrollTop += scroll;
            await settle();
            return top() - before + scroll;
        };
        const grow = await measure(() => {
            card.style.height = "650px";
        });
        const shrink = await measure(() => card.remove(), 37);
        const inside = await measure(() => current.prepend(card));
        card.remove();
        await settle();
        const below = await measure(() => current.append(card));
        card.remove();
        scroller.style.overflowAnchor = native;
        scroller.scrollTop = start;
        await settle();
        return { grow, shrink, inside, below };
    });
    for (const [step, shift] of Object.entries(shifts))
        assert.ok(Math.abs(shift) < 2, `Late layout (${step}) moved the paragraph by ${shift}px`);
}

async function testFastScroll(page, pane, mode) {
    // Keep an obsolete response pending even if its transport receives an abort.
    await page.evaluate((published) => {
        window.fastTurns = [];
        document.addEventListener("docs:reading-moved", () =>
            window.fastTurns.push(document.body.dataset.documentPath),
        );
        if (published) return;
        const registry = window.__doocConnections;
        const transport = registry?.items.get(registry.active) ?? window;
        const fetch = transport.fetch.bind(transport);
        const gate = new Promise((resolve) => {
            window.releaseSkippedChapter = resolve;
        });
        const destination = new Promise((resolve) => {
            window.releaseDestination = resolve;
        });
        transport.fetch = async (input, init) => {
            const url = new URL(input, location.href);
            const route = url.searchParams.get("route");
            if (
                ["/api/reading-page", "/api/page"].includes(url.pathname) &&
                ["/index", "/guide/details"].includes(route)
            ) {
                const response = await fetch(input, { ...init, signal: undefined });
                const body = await response.arrayBuffer();
                if (route === "/index" && url.pathname === "/api/reading-page")
                    window.skippedRequest = true;
                await (route === "/index" ? gate : destination);
                return new Response(body, { status: response.status, headers: response.headers });
            }
            return fetch(input, init);
        };
    }, mode === "standalone");
    const length = await page.evaluate(() => history.length);
    await pane.hover();
    await page.mouse.wheel(0, 1);
    const moveToCards = (...paths) =>
        pane.evaluate(async (scroller, paths) => {
            const positions = [];
            for (const path of paths) {
                const section = scroller.querySelector(
                    `.reading-section[data-reading-path="${path}"]`,
                );
                const start = () => section.querySelector(":scope > .reading-placeholder");
                const line = scroller.getBoundingClientRect().top + 80;
                scroller.scrollTop += start().getBoundingClientRect().top - line;
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
                const rows = [...document.querySelectorAll("#sidebar a.cur")];
                positions.push({
                    card:
                        section.querySelector(".reading-placeholder")?.getBoundingClientRect()
                            .height > 0,
                    row: rows.map((row) => row.closest("[data-reading-path]")?.dataset.readingPath),
                    document: document.body.dataset.documentPath,
                    top: start().getBoundingClientRect().top,
                });
            }
            return positions;
        }, paths);
    // Inline chapters have no transport gate. Keep the gesture in the browser so a slow
    // round trip to the test runner cannot turn the first card into a stop.
    const [passing, next] =
        mode === "standalone"
            ? await moveToCards("/index", "/guide/details")
            : await moveToCards("/index");
    assert.equal(passing.card, true);
    assert.deepEqual(passing.row, ["/index"]);
    assert.equal(passing.document, "/guide");
    if (mode !== "standalone") await page.waitForFunction(() => window.skippedRequest);
    const landing = next ?? (await moveToCards("/guide/details"))[0];
    assert.equal(landing.card, true);
    assert.ok(landing.row.length === 1 && ["/guide", "/guide/details"].includes(landing.row[0]));
    if (mode !== "standalone") {
        // The card stays until the complete page replaces it in one step.
        const section = pane.locator('[data-reading-path="/guide/details"]');
        const card = section.locator(".reading-placeholder");
        const wave = () => card.evaluate((el) => getComputedStyle(el, "::after").animationName);
        assert.equal(await wave(), "reading-wave");
        await page.emulateMedia({ reducedMotion: "reduce" });
        assert.equal(await wave(), "none");
        await page.emulateMedia({ reducedMotion: "no-preference" });
        assert.equal(await section.locator("article").count(), 0);
        assert.equal(await page.evaluate(() => document.body.dataset.documentPath), "/guide");
        await page.evaluate(() => window.releaseDestination());
    }
    await page.waitForFunction(() => document.body.dataset.documentPath === "/guide/details");
    await page.evaluate(async () => {
        window.releaseSkippedChapter?.();
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
    });
    const heading = pane.locator("article:not(.reading-section *) h1").first();
    assert.equal(await heading.innerText(), "Details");
    assert.ok(
        Math.abs((await heading.boundingBox()).y - landing.top) < 3,
        "The content at the reading line stays in place as the layout is filled",
    );
    if (mode === "editor")
        assert.match(await page.locator("#cm .cm-content").innerText(), /Details paragraph/);
    assert.equal(
        await pane.locator('[data-reading-path="/index"] .reading-placeholder').count(),
        1,
    );
    assert.deepEqual(await page.evaluate(() => window.fastTurns), ["/guide/details"]);
    assert.equal(await page.evaluate(() => history.length), length);
    await page.locator('#sidebar [data-reading-path="/guide"] > .nav-row > a').click();
    await page.waitForFunction(() => document.body.dataset.documentPath === "/guide");
}

export async function testContinuousReading(page, mode) {
    const editor = mode === "editor";
    const sidebar = page.locator("#sidebar");
    const toggle = sidebar.locator("#sidebar-display > #sidebar-font + #continuous-reading");
    const pane = page.locator(editor ? ".preview-pane.active" : "main");
    const readInPreview = async () => {
        await pane.hover();
        await page.mouse.wheel(0, 1);
    };
    const menu = page.getByRole("menu", { name: /Page layout|ページの表示/ });
    const icon = await toggle.locator("svg").innerHTML();
    const verifyMode = async (value, title = "Page layout") => {
        await sidebar
            .locator(`#continuous-reading[data-reading-mode="${value}"][aria-label="${title}"]`)
            .waitFor();
        assert.equal(await toggle.locator("svg").innerHTML(), icon);
        assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    };
    const openLayouts = async () => {
        if (await page.locator("body.sidebar-closed").count()) {
            await sidebar.locator("#sidebar-display").hover({ position: { x: 14, y: 14 } });
        }
        await toggle.click();
    };
    const choose = async (label) => {
        await openLayouts();
        await menu.getByRole("menuitemradio", { name: label, exact: true }).click();
    };
    await verifyMode("joined");
    await toggle.click();
    assert.equal(await menu.getByRole("menuitemradio").count(), 3);
    const joined = menu.getByRole("menuitemradio", { name: "Joined pages", exact: true });
    assert.equal(await joined.getAttribute("aria-checked"), "true");
    assert.equal(await joined.locator("small").isVisible(), true);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await toggle.evaluate((button) => document.activeElement === button), true);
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

    await testFastScroll(page, pane, mode);
    const globe = sidebar.locator("#sidebar-language");
    const languages = page.locator("#fm-lang-picker");
    if (mode === "standalone") {
        assert.equal(await globe.count(), 0);
    } else {
        const changeLanguage = async (language) => {
            await globe.click();
            if (!editor) {
                assert.equal(await languages.getAttribute("data-theme"), "dark");
                assert.equal(await languages.locator(".language-toggle").count(), 0);
                assert.deepEqual(await languages.getByRole("option").allTextContents(), [
                    "English",
                    "Japanese",
                ]);
                const current = languages.locator('[aria-current="true"]');
                assert.equal(
                    await current.getAttribute("data-value"),
                    language === "jpn" ? "eng" : "jpn",
                );
                assert.equal(await current.getAttribute("aria-selected"), "true");
                const search = languages.getByRole("combobox");
                await search.fill(language);
                assert.equal(await languages.getByRole("option").count(), 1);
            }
            await languages.locator(`[data-value="${language}"]`).click();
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
        .locator("article h1")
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
        await selectedRow(guide, "location");
        await branch.click();
        await selectedRow(sidebar.locator('[data-reading-path="/guide/details"] > .nav-row'));
        await collapse(branch);
        await selectedRow(guide, "location");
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
    if (mode === "reader") assert.equal(await globe.isVisible(), false);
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
    // An embedded frame can chain a scroll to the pane without sending its wheel event to the host.
    if (editor) await pane.hover();
    else await readInPreview();
    await prev.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await currentPage("/");
    await selectedRow(sidebar.locator("#sidebar-head"));
    const guideSection = pane.locator('.reading-section[data-reading-path="/guide"]');
    await readInPreview();
    await guideSection.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await currentPage("/guide");
    if (mode === "reader") assert.equal(await globe.isVisible(), true);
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
    await testLateLayout(article);
    await currentPage("/guide");
    const active = await article.elementHandle();
    const top = await active.evaluate((el) => el.getBoundingClientRect().top);
    await toggle.press("Space");
    await joined.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await verifyMode("compact");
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
    await testLateLayout(article);
    await currentPage("/guide");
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
    await choose("Single page");
    await verifyMode("separate");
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
    await choose("Joined pages");
    await verifyMode("joined");
    await pane.locator(".reading-section").first().waitFor({ state: "attached" });
    if (editor) {
        await readInPreview();
        await pane
            .locator('.reading-section[data-reading-path="/index"]')
            .evaluate((section) => section.scrollIntoView({ block: "start" }));
        await currentPage("/index");
        const gap = await pane.evaluate(async (scroller) => {
            const earlier = scroller.querySelector(".reading-before .reading-section article");
            const card = document.createElement("div");
            card.className = "reading-placeholder";
            earlier.append(card);
            const settle = async () => {
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
            };
            await settle();
            scroller.scrollTop = scroller.scrollHeight;
            await settle();
            card.remove();
            await settle();
            return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
        });
        assert.ok(Math.abs(gap) < 2, `Shrinking a card moved the end of the document by ${gap}px`);
    }
    if (!editor) {
        await choose("Joined pages (compact)");
        await page.reload();
        await verifyMode("compact");
        await pane.locator(".reading-section").first().waitFor({ state: "attached" });
        await toggle.press("ArrowDown");
        await menu.locator('[aria-checked="true"]').waitFor();
        assert.equal(
            await menu
                .locator('[aria-checked="true"]')
                .evaluate((item) => item === document.activeElement),
            true,
        );
        await page.keyboard.press("End");
        await page.keyboard.press("Enter");
        await verifyMode("separate");
        await page.reload();
        await verifyMode("separate");
        assert.equal(await pane.locator(".reading-divider").count(), 0);
    }
    if (mode === "reader") {
        await globe.press("ArrowDown");
        const list = await languages.boundingBox();
        assert.ok(
            list &&
                list.x >= 0 &&
                list.x + list.width <= 390 &&
                list.y >= 0 &&
                list.y + list.height <= 844,
        );
        assert.equal(await globe.getAttribute("aria-expanded"), "true");
        await page.keyboard.press("Escape");
        assert.equal(await languages.isVisible(), false);
        assert.ok(await globe.evaluate((button) => button === document.activeElement));
        for (const [legacy, value, label] of [
            ["0", "separate", "分離表示"],
            ["1", "joined", "連結表示"],
        ]) {
            await page.evaluate((saved) => {
                localStorage.setItem("docs:ui-language", "jpn");
                localStorage.setItem("docs:continuous-reading", saved);
            }, legacy);
            await page.reload();
            await verifyMode(value, "ページの表示");
            await openLayouts();
            assert.equal(
                await menu
                    .getByRole("menuitemradio", { name: label, exact: true })
                    .getAttribute("aria-checked"),
                "true",
            );
            await page.keyboard.press("Escape");
        }
        await choose("連結表示（余白を圧縮）");
        await verifyMode("compact", "ページの表示");
    }
}
