import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import {
    applications,
    blank,
    browserTest,
    inject,
    open,
    root,
    start,
    urls,
    waitForCollapsedSidebar,
} from "./browser-fixture.mjs";
import { testEmptyManifestSettings, testManifestSettings } from "./manifest-settings.mjs";
import {
    testEditorResizeRange,
    testPanelResizeFocus,
    testRemovalFileTree,
    testRootContents,
    testSidebarEditing,
    testSubformatDrafts,
} from "./sidebar-drafts.mjs";
import {
    testBrowserMcp,
    testBrowserWorkspace,
    testSocketWorkspace,
    testUnavailableWorkspaceBranch,
    testWorkerModes,
} from "./workspace-browser.mjs";
import { testWorkspaceFolder } from "./workspace-folder.mjs";

for (const mode of ["editor", "reader"]) {
    browserTest(`Subformat list copies an openable record URL in the ${mode}`, async (page) => {
        await open(page, urls[mode], mode === "editor");
        const route = await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Tasks$/ })
            .getAttribute("href");
        await page.goto(new URL(route, page.url()).href);
        if (mode === "reader") await page.setViewportSize({ width: 390, height: 844 });
        const board = page.locator('[data-subformat-page="task"]:visible').last();
        await board.locator('[data-subformat-setting="view"]').click();
        await board.locator('[data-setting-value="list"]:visible').click();
        const table = board.locator(".subformat-list-table");
        const row = table.locator("tbody[data-record-file]").first();
        const file = await row.getAttribute("data-record-file");
        assert.equal(await table.locator("thead").count(), 1);
        assert.equal(
            await table.locator("thead th").count(),
            await row.locator("tr:first-child > *").count(),
        );
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
            origin: new URL(page.url()).origin,
        });
        await row.getByRole("button", { name: "Copy link" }).click();
        await row.locator("[data-copied]").waitFor();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert.equal(
            new URL(copied).pathname,
            new URL(`_files/file/${encodeURIComponent(file)}`, urls[mode]).pathname,
        );
        const linked = await page.context().newPage();
        await linked.goto(copied);
        await linked.locator(".res-file-page h1").filter({ hasText: file }).first().waitFor();
    });

    browserTest(`Subformat schema page in ${mode}`, async (page) => {
        await open(page, urls[mode], mode === "editor");
        const board = await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Tasks$/ })
            .getAttribute("href");
        assert(board, "The task board has a navigation URL");
        await page.goto(new URL(board, page.url()).href);
        const title = page.locator(
            mode === "editor" ? "[data-subformat-trigger]" : ".subformat-schema-link",
        );
        await title.waitFor();
        assert.equal(await title.textContent(), "task");
        assert.equal(await title.locator("img.doc-icon, svg.nav-icon").count(), 1);
        assert.deepEqual(
            await page.locator("main h1:not(.reading-neighbors *):visible").allTextContents(),
            [],
        );
        if (mode === "editor") {
            assert.equal(await page.locator(".subformat-schema-link").count(), 0);
            await title.click();
            await page.getByRole("menuitemradio", { name: "task", exact: true }).waitFor();
            await page.getByRole("menuitem", { name: "Edit: task", exact: true }).click();
            await page.waitForSelector("#file-editor .schema-builder");
            assert.match(
                await page.locator(".file-editor-title").textContent(),
                /task\.schema\.json/,
            );
            await page.goto(new URL("_files/schema/task", urls[mode]).href);
        } else {
            assert.equal(await page.locator("[data-subformat-trigger]:visible").count(), 0);
            assert(
                await page.locator(".subformat-schema-link").evaluate((link) => {
                    const schema = link.getBoundingClientRect();
                    const toolbar = link.closest(".resource-toolbar").getBoundingClientRect();
                    return (
                        Math.abs(schema.left - toolbar.left) < 1 && schema.bottom <= toolbar.bottom
                    );
                }),
                "Board actions start at the left of their toolbar",
            );
            await title.click();
        }
        await page.locator(".json-schema").waitFor();
        assert(
            page.url().includes("/_files/schema/task"),
            "The URL identifies the type, not its file",
        );
        await page.reload();
        await page.locator(".json-schema").waitFor();
        assert.equal(await page.locator(".json-schema-page .err").count(), 0);
        assert.match(
            await page.locator(".json-schema summary").filter({ hasText: /^id\b/ }).textContent(),
            /string.*Required/,
        );
        const review = page.locator(".json-schema summary").filter({ hasText: /^review\b/ });
        await review.focus();
        await page.keyboard.press("Enter");
        assert(
            await review.evaluate((summary) => summary.parentElement.open),
            "Nested fields expand with the keyboard",
        );
        const reference = page.locator(".json-schema summary").filter({ hasText: /^project\b/ });
        await reference.click();
        const definition = reference
            .locator("..")
            .locator("summary")
            .filter({ hasText: /^\$ref\b/ });
        await definition.click();
        assert.match(await definition.locator("..").textContent(), /Project-relative path/);
        for (const width of [1440, 820, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            assert(
                await page
                    .locator(".json-schema-page")
                    .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
                `The schema fits at ${width}px`,
            );
        }
        if (mode === "editor") {
            await page.setViewportSize({ width: 1440, height: 1000 });
            await page.locator(".json-schema-page [data-resource-source]").click();
            await page.waitForSelector("#file-editor .schema-builder");
            await page.locator(".file-editor-heading .schema-mode-switch").click();
            await page.waitForSelector("#file-editor .cm-content");
            assert.equal(
                await page.locator("#validate, .cm-textfile-validate, #save:visible").count(),
                0,
            );
            assert.match(
                await page.locator(".file-editor-title").textContent(),
                /task\.schema\.json/,
            );
        }
    });
}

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

browserTest("Browser workspace persistence, themes and branches", async (page) => {
    await testBrowserWorkspace(page, urls.web);
});

browserTest("Working folders open discovered documents and receive Git clones", (page) =>
    testWorkspaceFolder(page, urls.web, join(root, "clone-source")),
);

for (const product of ["editor", "reader"])
    browserTest(
        `The same ${product} can choose a folder or start with a configured workspace`,
        async (page) => {
            const project = join(root, "workspace");
            const app = product === "editor" ? urls.web : await start(product, "web", project);
            const service = await start(product, "node", project, [
                "--client-origin",
                new URL(app).origin,
            ]);
            await page.goto(app);
            if (product === "editor") await page.locator("#editor-open-workspace:enabled").click();
            const chooser = page.getByRole("dialog", { name: "Open project" });
            await chooser.getByRole("button", { name: "Choose folder" }).waitFor();
            assert.equal(
                await chooser.locator('[data-method="server"], input[name="server"]').count(),
                0,
            );
            await page.route("**/dooc-client.json", async (route) => {
                const response = await route.fetch();
                await route.fulfill({
                    response,
                    json: { ...(await response.json()), server: service },
                });
            });
            await page.reload();
            await page
                .locator(product === "editor" ? "#cm .cm-content" : "main article")
                .first()
                .waitFor();
            assert.equal(await page.locator("#workspace-chooser").count(), 0);
            if (product === "reader")
                assert.equal(await page.locator("#cm .cm-content").count(), 0);
        },
    );

browserTest(
    "A CLI editor can switch from its project to a writable device folder",
    async (page) => {
        const project = join(root, "cli-folder-switch");
        mkdirSync(project);
        writeFileSync(join(project, "dooc.yaml"), "document: {title: Original, url: guide.md}\n");
        writeFileSync(join(project, "guide.md"), "Original CLI document");
        await open(page, await start("editor", "node", project));
        await page.evaluate(async () => {
            const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(
                "device",
                { create: true },
            );
            for (const [name, text] of [
                ["dooc.yaml", "document: {title: Folder, url: guide.md}\n"],
                ["guide.md", "Device folder document"],
            ]) {
                const file = await directory.getFileHandle(name, { create: true });
                const output = await file.createWritable();
                await output.write(text);
                await output.close();
            }
            window.showDirectoryPicker = async ({ mode }) => {
                if (mode !== "readwrite") throw new Error("Expected write access");
                return directory;
            };
        });
        await page.locator("#editor-open-workspace").click();
        const chooser = page.getByRole("dialog", { name: "Open project" });
        assert.equal(
            await chooser
                .getByRole("tab", { name: "Folder", exact: true })
                .getAttribute("aria-selected"),
            "true",
        );
        await chooser.getByRole("button", { name: "Choose folder", exact: true }).click();
        const editor = page.locator("#cm .cm-content");
        await editor.filter({ hasText: "Device folder document" }).waitFor();
        await editor.fill("Saved to the selected folder");
        await editor.press("Control+s");
        await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
        assert.equal(
            await page.evaluate(async () => {
                const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(
                    "device",
                );
                return (await (await directory.getFileHandle("guide.md")).getFile()).text();
            }),
            "Saved to the selected folder\n",
        );
        assert.equal(readFileSync(join(project, "guide.md"), "utf8"), "Original CLI document");
    },
);

browserTest("A server-only reader connects to its configured workspace", async (page) => {
    await page.route("**/dooc-client.json", (route) =>
        route.fulfill({ json: { worker: false, readOnly: true, server: urls.reader } }),
    );
    await page.goto(urls.reader);
    await page.locator("main article").first().waitFor();
    assert.equal(await page.locator("#workspace-chooser").count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("dooc.browser.workspaces")), null);
});

test("WebMCP provides editor controls and read-only tools in the reader", {
    timeout: 120_000,
}, async () => {
    const webMcpBrowser = await chromium.launch({
        args: ["--enable-features=WebMCPTesting", "--enable-blink-features=WebMCP,WebMCPTesting"],
    });
    try {
        await testBrowserMcp(await webMcpBrowser.newPage(), urls.web);
        const reader = await webMcpBrowser.newPage();
        await open(
            reader,
            await start("reader", "node", join(root, "workspace"), ["--only", "web-mcp"]),
            false,
        );
        await reader.waitForFunction(async () =>
            (await (document.modelContext ?? navigator.modelContext).getTools()).some(
                (tool) => tool.name === "read_doc",
            ),
        );
        const toggle = reader.locator("#sidebar-toggle");
        const expanded = await toggle.getAttribute("aria-expanded");
        assert.equal(await reader.locator("#open-mcp").count(), 0);
        await toggle.click();
        assert.notEqual(await toggle.getAttribute("aria-expanded"), expanded);
        assert.equal(await reader.locator("#open-mcp").count(), 0);
    } finally {
        await webMcpBrowser.close();
    }
});

for (const product of ["editor", "reader"])
    for (const mcp of [false, true])
        browserTest(`Browser Worker capabilities (${product}, MCP=${mcp})`, async (page) => {
            const url = await start(product, "web", join(root, "workspace"), [
                "--only",
                mcp ? "web-mcp" : "client",
            ]);
            await testWorkerModes(page, url, product === "reader", mcp);
        });

browserTest("Socket workspace branches and unavailable workspaces", async (page) => {
    const project = join(root, "branches");
    mkdirSync(project);
    const git = (...args) =>
        execFileSync("git", ["-C", project, ...args], {
            env: Object.fromEntries(
                Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
            ),
            stdio: "pipe",
        });
    git("init", "-b", "main");
    git("config", "user.name", "Workspace Test");
    git("config", "user.email", "fixture@dooc.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", devNull);
    writeFileSync(
        join(project, "dooc.yaml"),
        "system: { default_lang: eng }\ndocument: { title: Guide, url: guide.md }\n",
    );
    const guide = join(project, "guide.md");
    writeFileSync(guide, "# Workspace guide\n");
    git("add", "dooc.yaml", "guide.md");
    git("commit", "-m", "Create feature workspace");
    git("branch", "feature");
    writeFileSync(guide, "# Main workspace guide\n");
    git("commit", "-am", "Update the main guide");
    git("switch", "-c", "unavailable");
    git("rm", "dooc.yaml");
    git("commit", "-m", "Remove workspace manifest");
    git("switch", "main");
    await testSocketWorkspace(page, await start("editor", "node", project));
    await testUnavailableWorkspaceBranch(page, "unavailable");
});

browserTest("Browser extension storage", async (page) => {
    const file = join(root, "sample-extension.zip");
    execFileSync(process.execPath, ["--import", "tsx", "scripts/build/sample-extension.mjs", file]);
    await blank(page);
    await inject(page, "extensions");
    await page.evaluate(
        (data) =>
            window.testExtensionStorage(
                new File(
                    [Uint8Array.from(atob(data), (character) => character.charCodeAt(0))],
                    "sample-extension.zip",
                ),
            ),
        readFileSync(file).toString("base64"),
    );
});

browserTest(
    "Development editor and reader share saved content and mounted navigation",
    async (page) => {
        const project = join(root, "development");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            `system:
  default_lang: eng
document:
  title: Development
  url: guide.md
  icon: {light: icon.svg, dark: dark.svg}
  children:
    - document:
        title: Details
        url: details.md
`,
        );
        const source = join(project, "guide.md");
        const icon = join(project, "icon.svg");
        writeFileSync(icon, '<svg viewBox="0 0 8 8"><circle r="1"/></svg>');
        writeFileSync(join(project, "dark.svg"), '<svg viewBox="0 0 8 8"><circle r="3"/></svg>');
        writeFileSync(source, "Shared development document.\n");
        writeFileSync(join(project, "details.md"), "Development details.\n");
        const editorUrl = await start("editor", "node", project, [], true);
        const readerUrl = await start("reader", "node", project, [], true);
        const readerApplication = applications.at(-1);
        assert.notEqual(new URL(editorUrl).port, new URL(readerUrl).port);
        const reader = await page.context().newPage();
        const errors = [];
        reader.on("pageerror", (error) => errors.push(error.message));
        await open(page, editorUrl);
        await open(reader, readerUrl, false);
        assert.equal(await reader.locator("#cm").count(), 0);
        assert.equal(await reader.title(), "Development");
        const favicon = await reader
            .locator('head link[data-document-icon="light"]')
            .getAttribute("href");
        assert.match(Buffer.from(favicon.split(",")[1], "base64").toString(), /<circle r="1"\/>/);
        const editor = page.locator("#cm .cm-content");
        await editor.focus();
        await page.keyboard.press("Control+End");
        await page.keyboard.insertText("\nShared saved edit.");
        await editor.press("Control+s");
        await page.waitForFunction(() => document.getElementById("save").dataset.state === "saved");
        await reader.waitForFunction(() =>
            document.querySelector("main article")?.textContent.includes("Shared saved edit."),
        );
        assert(readFileSync(source, "utf8").includes("Shared saved edit."));
        await reader.locator(".nav-row a", { hasText: "Details" }).click();
        await reader.waitForFunction(() =>
            document.querySelector("main article")?.textContent.includes("Development details."),
        );
        assert.equal(new URL(reader.url()).pathname, "/details");
        assert.equal(await reader.title(), "Development");
        assert.equal(
            await reader.locator('head link[data-document-icon="light"]').getAttribute("href"),
            favicon,
        );
        await reader.locator("#site-title").click();
        await reader.waitForURL((url) => url.pathname === "/");
        await reader.locator('#site-title[aria-current="page"]').waitFor();
        writeFileSync(source, "Updated from the shared development source.\n");
        for (const current of [page, reader])
            await current.waitForFunction(() =>
                document
                    .querySelector("main article")
                    ?.textContent.includes("Updated from the shared development source."),
            );
        assert(
            (await editor.textContent()).includes("Updated from the shared development source."),
        );
        writeFileSync(icon, '<svg viewBox="0 0 8 8"><circle r="2"/></svg>');
        await reader.waitForFunction(() =>
            atob(
                document.querySelector('head link[data-document-icon="light"]').href.split(",")[1],
            ).includes('<circle r="2"/>'),
        );
        writeFileSync(join(project, "dark.svg"), '<svg viewBox="0 0 8 8"><circle r="4"/></svg>');
        await reader.waitForFunction(() =>
            [
                document.querySelector('head link[data-document-icon="dark"]')?.href,
                document.querySelector('#site-icon-slot img[data-theme-variant="dark"]')?.src,
            ].every((source) => source && atob(source.split(",")[1]).includes('<circle r="4"/>')),
        );
        assert.equal(await reader.title(), "Development");
        assert.deepEqual(errors, []);
        await reader.close();
        await readerApplication.close();
        assert.equal((await fetch(editorUrl)).status, 200);
    },
);

for (const dirty of [false, true]) {
    browserTest(
        `Manifest hot reload preserves ${dirty ? "unsaved" : "saved"} content`,
        async (page) => {
            const project = join(root, dirty ? "hmr-dirty" : "hmr-clean");
            mkdirSync(join(project, "contents/md"), { recursive: true });
            const manifest = join(project, "dooc.yaml");
            const source = join(project, "contents/md/guide.md");
            const writeManifest = (title, extra = false) =>
                writeFileSync(
                    manifest,
                    `system:\n  default_lang: eng\ndocument:\n  sidebar:\n    title: {eng: Test site}\n  children:\n    - document:\n        url: contents/md/guide.md\n        title: ${title}\n${extra ? "    - document:\n        url: contents/md/extra.md\n        title: Extra page\n" : ""}`,
                );
            writeManifest("Old title");
            writeFileSync(source, "Original body.\n");
            writeFileSync(join(project, "contents/md/extra.md"), "Extra body.\n");
            const url = await start("editor", "node", project);
            await open(page, new URL("guide", url).href);
            await page.evaluate(() => {
                const autosave = document.getElementById("opt-autosave");
                autosave.checked = false;
                autosave.dispatchEvent(new Event("change"));
                window.hmrDocument = document;
            });
            const editor = page.locator("#cm .cm-content");
            if (dirty) {
                await editor.focus();
                await page.keyboard.press("Control+End");
                await page.keyboard.insertText("\nUnsaved paragraph.");
                await page.keyboard.press("Shift+Home");
            }
            const content = await editor.textContent();
            const selection = await page.evaluate(() => getSelection().toString());
            writeManifest("New title", true);
            await page.waitForFunction(() => document.title === "New title — Test site");
            await page.waitForFunction(() =>
                document.querySelector("#nav-docs")?.textContent.includes("Extra page"),
            );
            assert.equal(await editor.textContent(), content);
            assert.equal(await page.evaluate(() => getSelection().toString()), selection);
            assert.equal(await page.evaluate(() => window.hmrDocument === document), true);
            assert.equal(
                await page.locator("#nav-docs a.cur .nav-label").textContent(),
                "New title",
            );
            assert.equal(await page.locator("main h1").count(), 0);
            assert.equal(readFileSync(source, "utf8"), "Original body.\n");
            if (dirty) {
                await page.keyboard.press("Control+z");
                assert(!(await editor.textContent()).includes("Unsaved paragraph."));
                await page.keyboard.press("Control+Shift+z");
                assert((await editor.textContent()).includes("Unsaved paragraph."));
            } else {
                await editor.focus();
                await page.keyboard.press("Control+End");
                await page.keyboard.insertText("\nSaved paragraph.");
            }
            await page.locator("#save").click();
            await page.waitForFunction(
                () => document.getElementById("save").dataset.state === "saved",
            );
            assert(
                readFileSync(source, "utf8").includes(
                    dirty ? "Unsaved paragraph." : "Saved paragraph.",
                ),
            );
            assert(readFileSync(manifest, "utf8").includes("title: New title"));
            assert(!readFileSync(manifest, "utf8").includes("title: Old title"));
        },
    );
}

browserTest(
    "manifest settings complete paths, preserve drafts, and reject conflicting saves",
    async (page) => {
        const project = join(root, "manifest-settings");
        mkdirSync(join(project, "contents/md"), { recursive: true });
        writeFileSync(
            join(project, "dooc.yaml"),
            "system:\n  default_lang: eng\ndocument:\n  title: Manifest settings\n  url: contents/md/guide.md\n  icon: {light: light.svg, dark: dark.svg}\n",
        );
        writeFileSync(join(project, "contents/md/guide.md"), "Guide body.\n");
        for (const theme of ["light", "dark"])
            writeFileSync(
                join(project, `${theme}.svg`),
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>',
            );
        await testManifestSettings(page, await start("editor", "node", project), project);
    },
);

browserTest(
    "manifest settings work without Markdown pages and preserve named manifests",
    async (page) => {
        const project = join(root, "empty-manifest");
        mkdirSync(project);
        const file = join(project, "team.dooc.yaml");
        writeFileSync(file, "document: {title: Empty workspace}\n");
        await testEmptyManifestSettings(page, await start("editor", "node", file), file);
        assert.equal(existsSync(join(project, "dooc.yaml")), false);
    },
);

browserTest(
    "Library and Format keep file sources, inline controls and native previews in server and browser workspaces",
    async (page) => {
        for (const runtime of ["node", "web"]) {
            const project = join(root, `format-${runtime}`);
            const files = {
                "dooc.yaml": `system:
  library: [urls, url-previews, skills]
  skills: [.agents/skills/review-docs/SKILL.md]
  format:
    ts: {codeblock: false, folders: [src]}
    svg: {folders: [assets]}
    issue: {codeblock: true}
json_subformats:
  - {ext: issue, format: json, schema: issue.schema.json}
document: {title: Formats, url: guide.md}
`,
                "guide.md":
                    '[Reference](https://example.com/)\n\n![](format/media/images?view=grid&columns=2&rows=1&folder=assets)\n\n```typescript\nconst inlineOnly = true;\n```\n\n```issue\n{"title":"Inline issue"}\n```\n',
                ".agents/skills/review-docs/SKILL.md":
                    "---\nname: review-docs\ndescription: Review clarity.\n---\nCheck the document checklist.\n",
                "assets/nested/second.svg":
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect x="2" y="2" width="16" height="16"/></svg>',
                "assets/third.svg":
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M10 2 18 18H2Z"/></svg>',
                "src/example.ts": "export const fileOnly = 42;\n",
                "assets/logo.svg":
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><title>Fig.logo</title><circle cx="10" cy="10" r="8"/></svg>',
                "issue.schema.json": '{"type":"object","properties":{"title":{"type":"string"}}}',
                "record.issue": '{"title":"File issue"}',
            };
            for (const [file, content] of Object.entries(files)) {
                mkdirSync(join(project, file, ".."), { recursive: true });
                writeFileSync(join(project, file), content);
            }
            const url = await start("editor", runtime, project);
            if (runtime === "node") await open(page, url);
            else {
                await page.goto(url);
                await page.locator("#editor-open-workspace").click();
                await page.getByRole("tab", { name: "New", exact: true }).click();
                await page.getByRole("radio", { name: "Browser storage" }).check();
                await page
                    .getByRole("dialog")
                    .getByRole("button", { name: "Create project", exact: true })
                    .click();
                await page.locator("#cm .cm-content").waitFor({ timeout: 90_000 });
                await page.evaluate(async (files) => {
                    const connection = window.__doocConnections.items.get(
                        window.__doocConnections.active,
                    );
                    for (const file of [
                        ...Object.keys(files).filter((file) => file !== "dooc.yaml"),
                        "dooc.yaml",
                    ]) {
                        const request = (input) =>
                            connection.fetch("/api/textfile", {
                                method: "POST",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({ file, ...input }),
                            });
                        const previous = await (await request({ action: "read" })).json();
                        const response = await request({
                            action: "save",
                            content: files[file],
                            base: previous.content ?? null,
                        });
                        if (!response.ok) throw new Error(await response.text());
                    }
                }, files);
                await page.reload();
                await page.locator("#editor-open-workspace").click();
                await page.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
                await page
                    .getByRole("dialog")
                    .getByRole("button", { name: "Open project", exact: true })
                    .click();
                await page.locator("#cm .cm-content").waitFor({ timeout: 90_000 });
            }
            const embed = page.locator(".preview-pane.active .format-collection");
            await embed.locator(".subformat-card").first().waitFor();
            assert.equal(
                await embed.locator("[data-format-layout]").getAttribute("title"),
                "Grid layout: 2 × 1",
            );
            assert.equal(await embed.locator(".subformat-card").count(), 2);
            await page.locator("#nav-library a").click();
            await page.locator('.resource-tabs a[aria-current="page"]').waitFor();
            assert.equal(await page.locator('.resource-tabs a[href$="/codeblocks"]').count(), 0);
            assert(
                await page
                    .locator(".resource-results")
                    .innerText()
                    .then((text) => text.includes("https://example.com/")),
            );
            await page.locator('.resource-tabs a[href$="/skills"]').click();
            const skill = page.locator(".resource-skill");
            await skill.waitFor();
            assert.equal(await skill.locator("summary > svg").count(), 1);
            await skill.locator("summary .resource-name").click();
            await skill.locator(".resource-body").waitFor();
            assert((await skill.innerText()).includes("Check the document checklist."));
            await page.locator(".pane-resource [data-resource-search]").fill("missing-skill");
            assert.equal(await skill.isVisible(), false);
            await page.locator(".pane-resource [data-resource-search]").fill("review");
            await skill.locator("[data-resource-source]").click();
            await page
                .locator('.cm-textfile[data-file=".agents/skills/review-docs/SKILL.md"]')
                .waitFor();
            await page.locator("#nav-format a").click();
            const picker = page.locator("[data-format-path]");
            await page
                .locator('.pane-resource [data-subformat-embed="format/all"] .subformat-card')
                .first()
                .waitFor();
            const recordIds = await page
                .locator(".pane-resource .subformat-card-details[id]")
                .evaluateAll((items) => items.map((item) => item.id));
            assert.equal(
                new Set(recordIds).size,
                recordIds.length,
                "Inline records retain unique controls",
            );
            await picker.selectOption("codes/ts");
            const tsItems = page.locator(
                '.pane-resource [data-subformat-embed="format/codes/ts"] .subformat-card',
            );
            await tsItems.waitFor();
            assert.equal(await tsItems.count(), 1);
            assert((await tsItems.innerText()).includes("fileOnly"));
            assert(!(await tsItems.innerText()).includes("inlineOnly"));
            await picker.selectOption("media/svg");
            const media = page.locator('.pane-resource [data-subformat-embed="format/media/svg"]');
            await media.locator(".format-preview iframe, .format-preview img").first().waitFor();
            await media.locator("[data-format-layout]").click();
            const resize = media.locator("[data-format-grid-resize]");
            const popupBox = await media.locator(".format-layout-popover").boundingBox();
            const editorBox = await resize.boundingBox();
            assert.equal(editorBox.width, editorBox.height);
            const cellBox = await resize.locator(".format-grid-boxes > rect").first().boundingBox();
            assert(Math.abs(cellBox.width - cellBox.height) < 1);
            const drag = async (x, y) => {
                const box = await resize.boundingBox();
                await page.mouse.move(box.x + box.width - 4, box.y + box.height - 4);
                await page.mouse.down();
                await page.mouse.move(box.x + box.width - 4 + x, box.y + box.height - 4 + y, {
                    steps: 5,
                });
            };
            await drag(48, 48);
            const growing = await media.locator(".format-layout-popover").boundingBox();
            assert.equal(growing.width, popupBox.width);
            assert.equal(growing.height, popupBox.height);
            assert.equal(await resize.locator(".format-grid-boxes > rect").count(), 30);
            assert(
                (await resize.locator(".format-grid-boxes > rect").first().boundingBox()).width <
                    cellBox.width,
            );
            await page.mouse.up();
            await drag(48, 48);
            assert.equal(await resize.locator(".format-grid-boxes > rect").count(), 2);
            assert.equal(await resize.locator(".format-grid-ellipsis").count(), 1);
            assert.equal(await media.locator(".format-grid-size output").innerText(), "9 × 8");
            await page.mouse.up();
            await drag(-112, -112);
            await page.mouse.up();
            assert.equal(await media.locator(".format-grid-size output").innerText(), "2 × 1");
            await page.keyboard.press("Escape");
            await page.waitForFunction(
                () =>
                    document.querySelectorAll(".pane-resource .format-collection .subformat-card")
                        .length === 2,
            );
            await media.getByRole("button", { name: "Next", exact: true }).click();
            assert.equal(await media.locator(".subformat-card").count(), 1);
            await media.locator("[data-format-folder]").selectOption("assets/nested");
            assert.equal(await media.locator(".subformat-card").count(), 1);
            assert((await media.innerText()).includes("second.svg"));
            await picker.selectOption("issue");
            await page
                .locator('.pane-resource [data-resource-inline][data-resource-group="issue"]')
                .waitFor();
            await page.locator("#nav-manifest a").click();
            const toggle = page.locator('[name="system.format.ts.codeblock"]');
            await toggle.selectOption("true");
            await toggle.press("ControlOrMeta+s");
            await page.waitForFunction(
                () => document.querySelector("#manifest-manager")?.dataset.dirty === "false",
            );
            await page.locator("#nav-format a").click();
            await picker.selectOption("codes/ts");
            await page.waitForFunction(
                () =>
                    document.querySelectorAll(".pane-resource .format-collection .subformat-card")
                        .length === 2,
            );
            await page.locator(".nav-create").first().click();
            await page.locator('[data-page-type="format"]').click();
            await page.locator('#nav-subformat-menu [data-page="svg"]').click();
            await page.locator('#nav-page-menu[aria-busy="true"]').waitFor({ state: "detached" });
            await page.locator("#nav-manifest a").click();
            await page.locator("#manifest-manager").waitFor();
            await page.locator('#nav-docs a[title="svg" i]').click();
            const svgPage = page.locator(
                'main:not([aria-busy="true"]) [data-subformat-embed="format/svg"]',
            );
            await svgPage
                .locator('.format-card iframe[data-doc-figure-frame="svg"]')
                .first()
                .waitFor();
            assert.equal(await svgPage.locator(".format-card").count(), 3);
            await svgPage.locator('[data-format-view="table"]').click();
            const rows = svgPage.locator("tbody tr");
            await rows.nth(2).waitFor();
            assert.equal(await rows.count(), 3);
            // A late workspace refresh must keep the user's view on the same format page.
            const previous = await svgPage.elementHandle();
            await page.evaluate(() => window.__docsHmr.onContent(["assets/logo.svg"]));
            await page.waitForFunction((board) => !board.isConnected, previous);
            await rows.nth(2).waitFor();
            assert.equal(await rows.count(), 3);
            assert.equal(
                await svgPage.locator('[data-format-view="table"]').getAttribute("aria-pressed"),
                "true",
            );
        }
    },
);

for (const scenario of [
    testRootContents,
    testPanelResizeFocus,
    testEditorResizeRange,
    testSidebarEditing,
    testSubformatDrafts,
    testRemovalFileTree,
])
    browserTest(scenario.name, (page) => scenario(page, root, start, open));
