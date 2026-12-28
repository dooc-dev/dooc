import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { buildBundle } from "../../dist/server/build.js";
import {
    browserTest,
    editorTests,
    inject,
    open,
    root,
    start,
    urls,
    waitForCollapsedSidebar,
} from "./browser-fixture.mjs";
import { testContinuousReading } from "./continuous-reading.mjs";
import { testLinkGraph } from "./link-graph.mjs";
import { testPageJump } from "./page-jump.mjs";
import {
    testCollapsedPageClicks,
    testSidebarDisclosure,
    testSidebarProjection,
} from "./sidebar-disclosure.mjs";
import {
    testEditorResizeRange,
    testPanelResizeFocus,
    testRemovalFileTree,
    testRootContents,
    testSidebarEditing,
    testSubformatDrafts,
} from "./sidebar-drafts.mjs";
import { testSidebarReorder, testUxNavigation } from "./ux-navigation.mjs";

browserTest("testNavRename", async (page) => {
    const project = join(root, "sidebar-rename");
    mkdirSync(project);
    const manifest = join(project, "dooc.yaml");
    writeFileSync(
        manifest,
        "document:\n  title: Home\n  url: home.md\n  children:\n    - document: {title: Guide, url: guide.md, children: [{document: {title: Notes, url: notes.md}}]}\n",
    );
    writeFileSync(join(project, "home.md"), "Home page.\n");
    writeFileSync(join(project, "guide.md"), "Guide body.\n");
    writeFileSync(join(project, "notes.md"), "Notes.\n");
    const url = await start("editor", "node", project);
    await open(page, new URL("guide", url).href);
    await inject(page, "nav-rename");
    await page.evaluate(() => window.testNavRename());
    assert.equal(
        parse(readFileSync(manifest, "utf8")).document.children[0].document.title,
        "Guide",
    );
    assert.match(readFileSync(join(project, "guide.md"), "utf8"), /^Guide body\.$/m);
});

browserTest("Link graph reflows and inspects missing and available pages", (page) =>
    testLinkGraph(page, root, start, open, buildBundle),
);

browserTest(
    "Navigation preserves the latest click, history entry and external update",
    async (page) => {
        const project = join(root, "ux-navigation");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            "document:\n  title: Handbook\n  url: home.md\n  children:\n    - document: { title: Alpha, url: alpha.md }\n    - document: { title: Beta, url: beta.md }\n    - document: { title: Gamma, url: gamma.md }\n",
        );
        for (const name of ["Home", "Alpha", "Beta", "Gamma"])
            writeFileSync(
                join(project, `${name.toLowerCase()}.md`),
                `# ${name}\n\n${name} body.\n`,
            );
        const url = await start("editor", "node", project);
        await testUxNavigation(page, url);
        const rootToggle = page.locator("[data-nav-root-toggle]");
        await rootToggle.click();
        assert.equal(await rootToggle.getAttribute("data-expansion"), "closed");
        await rootToggle.click();
        assert.equal(await rootToggle.getAttribute("data-expansion"), "children");
        await testSidebarReorder(page, url);
    },
);

for (const mode of ["editor", "reader", "standalone"]) {
    browserTest(`Continuous reading follows the sidebar tree (${mode})`, async (page) => {
        const project = join(root, `continuous-${mode}`);
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            `system: { default_lang: eng }
document:
  title: Handbook
  url: home.md
  children:
    - document:
        title: Guide
        url: guide.md
        children:
          - document:
              title: Details
              url: details.md
              children:
                - document: { title: Example, url: example.html }
    - document: { title: Index, url: index.md }
`,
        );
        for (const name of ["Home", "Guide", "Details", "Index"])
            writeFileSync(
                join(project, `${name.toLowerCase()}.md`),
                `# ${name}\n\n${["Details", "Index"].includes(name) ? `${name} introduction.\n\n![Map](map.svg)\n\n${name} after the map.\n\n` : ""}${(`${name} paragraph.\n\n`).repeat(35)}\n## Shared heading\n`,
            );
        writeFileSync(
            join(project, "map.svg"),
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120"><path d="M0 60h320" stroke="gray"/></svg>',
        );
        writeFileSync(
            join(project, "example.html"),
            "<html><body><h1>Example</h1><p>A linked file page.</p></body></html>",
        );
        mkdirSync(join(project, "locales/jpn"), { recursive: true });
        for (const name of ["guide", "details"])
            writeFileSync(
                join(project, `locales/jpn/${name}.md`),
                `# Translated ${name}\n\n${"Translated paragraph.\n\n".repeat(10)}`,
            );
        const published = mode === "standalone";
        let url;
        if (published) {
            const file = join(project, "index.html");
            writeFileSync(file, (await buildBundle(project, { format: "html" })).data);
            url = `${pathToFileURL(file).href}#/guide`;
            await page.context().setOffline(true);
        } else {
            url = new URL("guide?lang=eng", await start(mode, "node", project)).href;
        }
        await open(page, url, mode === "editor");
        await testContinuousReading(page, mode);
        if (mode === "editor") {
            assert.match(
                readFileSync(join(project, "guide.md"), "utf8"),
                /Draft kept while reading/,
            );
            assert.doesNotMatch(
                readFileSync(join(project, "details.md"), "utf8"),
                /Draft kept while reading/,
            );
        }
    });
}

for (const mode of ["editor", "reader", "standalone"])
    browserTest(
        `Space + arrow page jumps and collapsed sidebar icon navigation (${mode})`,
        async (page) => {
            const project = join(root, `page-jump-${mode}`);
            mkdirSync(project);
            writeFileSync(
                join(project, "dooc.yaml"),
                `document:
  title: Handbook
  url: home.md
  children:
    - document:
        title: Alpha
        url: alpha.md
        children:
          - document:
              title: Alpha One
              url: alpha-one.md
              children:
                - document: { title: Deep, url: deep.md }
          - document: { title: Alpha Two, url: alpha-two.md }
    - document: { title: Beta, url: beta.md }
    - document: { title: Gamma, url: gamma.md }
`,
            );
            for (const name of ["Home", "Alpha", "Alpha One", "Alpha Two", "Deep", "Beta", "Gamma"])
                writeFileSync(
                    join(project, `${name.toLowerCase().replaceAll(" ", "-")}.md`),
                    `# ${name}\n\n${`${name} body.\n\n`.repeat(40)}`,
                );
            if (mode === "standalone") {
                const output = join(root, "page-jump.html");
                writeFileSync(output, (await buildBundle(project, { format: "html" })).data);
                await testPageJump(page, pathToFileURL(output).href, false, false);
            } else await testPageJump(page, await start(mode, "node", project), mode === "editor");
            await testSidebarDisclosure(page);
            await testSidebarProjection(page);
            await testCollapsedPageClicks(page);
        },
    );

browserTest(
    "Collapsed display controls open horizontally on hover and keyboard focus",
    async (page) => {
        for (const mode of ["editor", "reader"]) {
            await open(page, urls[mode], mode === "editor");
            const toggle = page.locator("#sidebar-toggle");
            if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
            await waitForCollapsedSidebar(page);
            const display = page.locator("#sidebar-display");
            const waitForStrip = (open) =>
                page.waitForFunction((open) => {
                    const row = document.getElementById("sidebar-display");
                    const end = row.getBoundingClientRect().right;
                    const controls = [...row.querySelectorAll(".pbtn")];
                    const shown = controls.filter(
                        (control) => control.getBoundingClientRect().right <= end,
                    );
                    return shown.length === (open ? controls.length : 1);
                }, open);
            await waitForStrip(false);
            const first = display.locator(".pbtn").first();
            const box = await first.boundingBox();
            const card = await display.boundingBox();
            const rail = await page.locator("#sidebar-content").boundingBox();
            const icon = await first.locator("svg").boundingBox();
            assert.equal(card.width, card.height);
            assert.equal(card.x + card.width / 2, rail.x + rail.width / 2);
            assert.equal(icon.x + icon.width / 2, card.x + card.width / 2);
            assert.equal(icon.y + icon.height / 2, card.y + card.height / 2);
            const tree = page.locator("#nav-docs");
            const before = await tree.boundingBox();
            await first.hover();
            await waitForStrip(true);
            assert.deepEqual(await first.boundingBox(), box);
            assert.deepEqual(await tree.boundingBox(), before);
            const layout = display.locator("#continuous-reading");
            await layout.hover();
            const last = await layout.boundingBox();
            assert(last.x > box.x && last.y === box.y);
            const tip = await page.locator("#sidebar-tooltip").boundingBox();
            assert(tip.y + tip.height <= box.y || tip.y >= box.y + box.height);
            await layout.click();
            await page.locator("#reading-layout-menu").waitFor();
            await page.mouse.move(480, 80);
            await waitForStrip(true);
            await page.keyboard.press("Escape");
            await page.locator("#reading-layout-menu").waitFor({ state: "hidden" });
            assert(await layout.evaluate((element) => element === document.activeElement));
            await waitForStrip(true);
            await page.mouse.move(490, 90);
            await waitForStrip(false);
            await first.hover();
            await waitForStrip(true);
            // The browser sends no pointerout for an icon replaced under the pointer.
            await display.evaluate((element) => {
                element.addEventListener("pointerout", (event) => event.stopPropagation(), {
                    once: true,
                });
            });
            await page.mouse.move(480, 80);
            await page.mouse.move(490, 90);
            await waitForStrip(false);
            await toggle.focus();
            await first.focus();
            await page.keyboard.press("Tab");
            await waitForStrip(true);
            assert(
                await display
                    .locator(".pbtn:nth-child(2)")
                    .evaluate((element) => element === document.activeElement),
            );
            assert.equal(await toggle.getAttribute("aria-expanded"), "false");
        }
    },
);

browserTest("Sidebar collapse limits motion and canvas resizing in a long tree", async (page) => {
    await open(page, urls.editor);
    await inject(page, "sidebar-collapse");
    await page.evaluate(() => window.testLongSidebar());
});

browserTest("Sidebar collapse", async (page) => {
    await open(page, urls.reader, false);
    await inject(page, "sidebar-collapse");
    await page.evaluate(() => window.testSidebarCollapse());
    await page.evaluate(() => window.testSidebarMotion());
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.testSidebarMotion());
});

browserTest(
    "Collapsed sidebar titles stay hidden during touch gestures",
    async (page) => {
        const session = await page.context().newCDPSession(page);
        const touch = (type, points = []) =>
            session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
        for (const mode of ["reader", "editor"]) {
            await open(page, urls[mode], mode === "editor");
            const row = page.locator("#nav-docs .nav-row").first();
            const box = await row.boundingBox();
            const point = { x: 26, y: box.y + box.height / 2 };
            const tip = page.getByRole("tooltip");
            const url = page.url();
            await touch("touchStart", [point]);
            await touch("touchMove", [{ x: point.x, y: point.y + 40 }]);
            assert.equal(await tip.isVisible(), false, "A swipe keeps the title hidden");
            await touch("touchEnd");
            await page.touchscreen.tap(point.x, point.y);
            await page.waitForSelector("body:not(.sidebar-closed)");
            assert.equal(page.url(), url, "A short tap still opens the sidebar");
            await page.locator("#sidebar-toggle").tap();
            await page.waitForSelector("body.sidebar-closed");
            await touch("touchStart", [point]);
            await page.waitForTimeout(450);
            assert.equal(await tip.isVisible(), false, "A stationary touch keeps the title hidden");
            await touch("touchEnd");
            assert.equal(await tip.isVisible(), false);
        }
        await session.detach();
    },
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
);

browserTest("Sidebar progress preserves velocity and measures each title once", async (page) => {
    await open(page, urls.reader, false);
    await inject(page, "nav-loading");
    await page.evaluate(() => window.testNavLoading());
    await page.evaluate(() => {
        const root = document.getElementById("site-title");
        root.classList.remove("cur");
        const link = document.querySelector("#nav-groups .nav-row > a");
        link.classList.add("cur");
        const label = link.querySelector(".nav-label");
        label.style.maxWidth = "64px";
        label.textContent = "A long navigation title clipped to the available width";
    });
    await page.evaluate(() => window.testNavLoading());
});

browserTest("Sidebar stays responsive while document content loads", async (page) => {
    const project = join(root, "sidebar-loading");
    mkdirSync(project);
    writeFileSync(
        join(project, "dooc.yaml"),
        "document:\n  title: Navigation\n  url: home.md\n  children:\n    - document:\n        title: Slow\n        url: slow.md\n        children:\n          - document: { title: Nested, url: nested.md }\n    - document: { title: Fast, url: fast.md }\n",
    );
    for (const name of ["home", "slow", "nested", "fast"])
        writeFileSync(join(project, `${name}.md`), `${name} document content.\n`);
    for (const product of ["editor", "reader"]) {
        const ui = Promise.withResolvers();
        if (product === "reader")
            await page.route(
                "**/assets/ui.js",
                async (route) => {
                    await ui.promise;
                    await route.continue();
                },
                { times: 1 },
            );
        await page.goto(await start(product, "node", project));
        await page.getByText("home document content.", { exact: true }).last().waitFor();
        // The editor takes over link clicks once its client has started.
        if (product === "editor") await page.locator("#cm .cm-content").waitFor();
        await page.evaluate(() => {
            window.retainedSidebar = document.getElementById("sidebar");
            const state = globalThis.__doocConnections;
            const connection = state.items.get(state.active);
            const fetch = connection.fetch;
            connection.fetch = async (...args) => {
                const response = await fetch(...args);
                const url = new URL(args[0], location.href);
                if (url.searchParams.get("route") === "/slow" || url.pathname.endsWith("/slow")) {
                    const html = await response.text();
                    window.loadedReaderAssets =
                        html.includes('src="/assets/ui.js"') || html.includes("data-initial-theme");
                    const bytes = new TextEncoder().encode(html);
                    if (Number(response.headers.get("content-length")) !== bytes.length)
                        throw new Error("Page length must match its serialized UTF-8 body");
                    await new Promise((resolve) => {
                        window.releaseSlowHeaders = resolve;
                    });
                    let canceled = false;
                    const body = new ReadableStream({
                        start(controller) {
                            const split = Math.floor(bytes.length / 2);
                            window.releaseSlowChunk = () =>
                                controller.enqueue(bytes.slice(0, split));
                            window.releaseSlowPage = () => {
                                window.slowPageReturned = true;
                                if (canceled) return;
                                controller.enqueue(bytes.slice(split));
                                controller.close();
                            };
                        },
                        cancel() {
                            canceled = true;
                        },
                    });
                    const headers = new Headers(response.headers);
                    if (window.slowUnknownLength) headers.delete("content-length");
                    return new Response(body, { headers });
                }
                return response;
            };
        });
        const slow = page.locator("#nav-groups a").filter({ hasText: /^Slow$/ });
        await slow.click();
        await page.waitForFunction(() => !!window.releaseSlowHeaders);
        if (product === "reader")
            assert.equal(await page.evaluate(() => window.loadedReaderAssets), false);
        ui.resolve();
        assert.equal(await slow.getAttribute("aria-current"), "page");
        assert.equal(await slow.getAttribute("aria-busy"), "true");
        assert.equal(await slow.locator(".nav-label").getAttribute("data-nav-loading"), "pending");
        const pending = await slow.locator(".nav-label").evaluate(async (label) => {
            const animation = label.getAnimations()[0];
            if (!animation) throw new Error("The fill must start before response headers arrive");
            await animation.ready;
            await new Promise((resolve) => requestAnimationFrame(resolve));
            const started = parseFloat(getComputedStyle(label).getPropertyValue("--nav-progress"));
            animation.pause();
            animation.currentTime = Number(animation.effect.getTiming().duration) / 5;
            const style = getComputedStyle(label);
            return {
                started,
                progress: parseFloat(style.getPropertyValue("--nav-progress")),
                iterations: animation.effect.getTiming().iterations,
                clip: style.backgroundClip,
                decoration: style.textDecorationLine,
            };
        });
        assert(pending.started > 0);
        assert(pending.progress > 0);
        assert.equal(pending.iterations, 1);
        assert.equal(pending.clip, "text");
        assert.equal(pending.decoration, "none");
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.waitForFunction(
            () =>
                document.querySelector('[data-nav-loading="pending"]').getAnimations().length === 0,
        );
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.emulateMedia({ forcedColors: "active" });
        const forced = await slow.locator(".nav-label").evaluate((label) => ({
            color: getComputedStyle(label).color,
            animation: getComputedStyle(label).animationName,
        }));
        assert.notEqual(forced.color, "rgba(0, 0, 0, 0)");
        assert.equal(forced.animation, "none");
        await page.emulateMedia({ forcedColors: "none" });
        await page.evaluate(() => window.releaseSlowHeaders());
        await page.waitForFunction(() => !!window.releaseSlowChunk);
        await page.evaluate(() => window.releaseSlowChunk());
        await page.waitForFunction(() => {
            const label = document.querySelector('[data-nav-loading="bytes"]');
            return parseFloat(label?.style.getPropertyValue("--nav-progress")) > 0;
        });
        const fill = await slow.locator(".nav-label").evaluate(async (label) => {
            const animation = label.getAnimations()[0];
            if (!animation) throw new Error("Byte progress must interpolate smoothly");
            await animation.ready;
            animation.pause();
            animation.currentTime = 120;
            const intermediate = parseFloat(
                getComputedStyle(label).getPropertyValue("--nav-progress"),
            );
            animation.finish();
            const range = document.createRange();
            range.selectNodeContents(label);
            return {
                intermediate,
                amount: parseFloat(label.style.getPropertyValue("--nav-progress")),
                width: Math.min(label.clientWidth, range.getBoundingClientRect().width),
                clip: getComputedStyle(label).backgroundClip,
            };
        });
        assert(Math.abs(fill.amount / fill.width - 0.5) < 0.01);
        assert(fill.intermediate > 0 && fill.intermediate < fill.amount);
        assert.equal(fill.clip, "text");
        const toggle = slow.locator("..").locator(".nav-tree-toggle");
        await toggle.click();
        assert.equal(await toggle.getAttribute("aria-expanded"), "true");
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Fast$/ })
            .click();
        await page.getByText("fast document content.", { exact: true }).last().waitFor();
        await page.evaluate(() => window.releaseSlowPage());
        await page.waitForFunction(() => window.slowPageReturned);
        await page.evaluate(
            () =>
                new Promise((resolve) =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
        );
        assert.equal(
            await page.evaluate(
                () => document.getElementById("sidebar") === window.retainedSidebar,
            ),
            true,
        );
        assert.equal(await page.locator("#nav-groups a.cur").innerText(), "Fast");
        assert.match(await page.locator("main").innerText(), /fast document content/);
        assert.equal(await page.locator("main").getAttribute("aria-busy"), null);
        const completeFill = async (link) => {
            await link.locator('[data-nav-loading="complete"]').waitFor();
            assert.equal(await link.getAttribute("aria-busy"), null);
            const fill = await link.locator(".nav-label").evaluate((label) => {
                const style = getComputedStyle(label);
                const swatch = document.createElement("span");
                swatch.style.color = "var(--c-accent)";
                label.parentElement.append(swatch);
                const accent = getComputedStyle(swatch).color;
                swatch.remove();
                return {
                    color: style.color,
                    accent,
                    background: style.backgroundImage,
                    animation: style.animationName,
                };
            });
            assert.equal(fill.color, fill.accent);
            assert.equal(fill.background, "none");
            assert.equal(fill.animation, "none");
        };
        const fast = page.locator("#nav-groups a").filter({ hasText: /^Fast$/ });
        await completeFill(fast);
        assert.equal(await slow.locator("[data-nav-loading]").count(), 0);
        assert.equal(await slow.getAttribute("aria-busy"), null);
        assert.equal(
            await slow.evaluate(
                (link) =>
                    performance.getEntriesByName(`dooc:navigation:${link.getAttribute("href")}`)
                        .length,
            ),
            0,
            "Canceled loads must not train the duration estimate",
        );
        for (const unknown of [false, true]) {
            await page.evaluate((unknown) => {
                window.slowUnknownLength = unknown;
                delete window.releaseSlowHeaders;
                delete window.releaseSlowChunk;
            }, unknown);
            const estimate = await slow.evaluate((link) => {
                const name = `dooc:navigation:${link.getAttribute("href")}`;
                const previous = performance.getEntriesByName(name).at(-1)?.duration;
                const recent = performance.getEntriesByName("dooc:navigation").at(-1)?.duration;
                link.click();
                const label = link.querySelector(".nav-label");
                const animation = label.getAnimations()[0];
                if (!animation) throw new Error("A new load must start a single estimated fill");
                const duration = animation.effect.getTiming().duration;
                animation.finish();
                return { previous, recent, duration };
            });
            const expected = Math.max(240, estimate.previous ?? estimate.recent) * 3;
            assert(
                Math.abs(estimate.duration - expected) < 0.001,
                `Expected a ${expected} ms fill, got ${estimate.duration} ms`,
            );
            if (unknown) assert(estimate.previous > 0, "Revisits use this destination's duration");
            await page.waitForFunction(() => !!window.releaseSlowHeaders);
            assert.equal(await fast.locator("[data-nav-loading]").count(), 0);
            await page.evaluate(() => window.releaseSlowHeaders());
            await page.waitForFunction(() => !!window.releaseSlowChunk);
            await page.evaluate(() => window.releaseSlowChunk());
            await slow.locator(`[data-nav-loading="${unknown ? "pending" : "bytes"}"]`).waitFor();
            const held = await slow.locator(".nav-label").evaluate((label) => {
                const range = document.createRange();
                range.selectNodeContents(label);
                return (
                    parseFloat(getComputedStyle(label).getPropertyValue("--nav-progress")) /
                    Math.min(label.clientWidth, range.getBoundingClientRect().width)
                );
            });
            assert(
                held >= 0.899 && held < 1,
                "Late byte metadata must not reverse or complete the fill",
            );
            await page.evaluate(() => window.releaseSlowPage());
            await page.getByText("slow document content.", { exact: true }).last().waitFor();
            await completeFill(slow);
            await fast.click();
            await page.getByText("fast document content.", { exact: true }).last().waitFor();
            await completeFill(fast);
            assert.equal(await slow.locator("[data-nav-loading]").count(), 0);
        }
    }
});

for (const scenario of [
    testRootContents,
    testPanelResizeFocus,
    testEditorResizeRange,
    testSidebarEditing,
    testSubformatDrafts,
    testRemovalFileTree,
])
    browserTest(scenario.name, (page) => scenario(page, root, start, open));

editorTests({ "nav-create": "testNavCreate" });
