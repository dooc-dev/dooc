import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { buildBundle } from "../../dist/server/build.js";
import { browserTest, injectedTests, open, root, start, urls } from "./browser-fixture.mjs";
import { primaryArticle } from "./reading-surface.mjs";
import { testSidebarMarkdown, testWebSidebarMarkdown } from "./sidebar-markdown.mjs";

browserTest("Document roots, included editors and standalone redirects", async (page) => {
    const project = join(root, "document-tree");
    mkdirSync(join(project, "child"), { recursive: true });
    writeFileSync(
        join(project, "dooc.yaml"),
        `document:
  title: Handbook
  children:
    - document:
        title: Reference
        url: child/dooc.yaml
    - document:
        title: Shortcut
        url: /child
    - document:
        title: Website
        url: https://example.com/
`,
    );
    writeFileSync(join(project, "child/dooc.yaml"), "document:\n  title: Guide\n  url: guide.md\n");
    writeFileSync(join(project, "child/guide.md"), "# Child guide\n\n![](example.txt)\n");
    writeFileSync(join(project, "child/example.txt"), "Child content\n");
    const url = await start("editor", "node", project);
    await open(page, url);
    await page.locator("main .idx").waitFor();
    await page.locator('#site-title.cur[aria-current="page"]').waitFor();
    assert.equal(
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Handbook$/ })
            .count(),
        0,
    );
    assert.equal(
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Website$/ })
            .getAttribute("data-jump-url"),
        "https://example.com/",
    );
    assert.match(await page.locator("main").textContent(), /Reference/);
    assert.deepEqual(
        await page.locator(primaryArticle).locator("h1:visible").allTextContents(),
        [],
    );
    await page
        .locator("#nav-groups a")
        .filter({ hasText: /^Reference$/ })
        .click();
    await page.locator('[data-file="child/example.txt"]').first().waitFor();
    await page.locator("#site-title:not(.cur):not([aria-current])").waitFor();
    assert.match(await page.locator("#cm .cm-content").textContent(), /example\.txt/);
    assert.match(await page.locator("main").textContent(), /Child content/);
    await page.locator("#site-title").click();
    await page.waitForURL((current) => !current.pathname.endsWith("/child"));
    await page.locator('#site-title.cur[aria-current="page"]').waitFor();
    await page.locator("main .idx").waitFor();
    assert.equal(await page.locator("#nav-groups a.cur").count(), 0);
    assert.match(await page.locator("main").textContent(), /Reference/);
    for (const redirect of [false, true]) {
        if (redirect) {
            const file = join(project, "dooc.yaml");
            writeFileSync(
                file,
                readFileSync(file, "utf8").replace(
                    "  title: Handbook",
                    "  title: Handbook\n  url: redirect:first",
                ),
            );
        }
        const result = await buildBundle(project, { format: "html" });
        const file = join(root, redirect ? "redirect.html" : "index.html");
        writeFileSync(file, result.data);
        await page.goto(pathToFileURL(file).href);
        await page.locator(primaryArticle).waitFor();
        if (redirect) {
            await page.waitForURL((current) => current.hash === "#/child");
            assert.match(await page.locator("main").textContent(), /Child content/);
            assert.equal(await page.locator("#site-title").getAttribute("aria-current"), null);
            await page.locator("#site-title").click();
            await page.waitForURL((current) => current.hash === "#/child");
        } else {
            assert.match(await page.locator("main").textContent(), /Reference/);
            assert.deepEqual(
                await page.locator(primaryArticle).locator("h1:visible").allTextContents(),
                [],
            );
            assert.equal(new URL(page.url()).hash, "");
            await page.locator('#site-title.cur[aria-current="page"]').waitFor();
            await page
                .locator("#nav-groups a")
                .filter({ hasText: /^Reference$/ })
                .click();
            await page.locator("#site-title:not(.cur):not([aria-current])").waitFor();
            await page.locator("#site-title").press("Enter");
            await page.locator('#site-title.cur[aria-current="page"]').waitFor();
            assert.equal(new URL(page.url()).hash, "#/");
        }
    }
});

browserTest("CLI document links and reloads at /client, /server and /mcp", async (page) => {
    const project = join(root, "document-routes");
    mkdirSync(project);
    const names = ["client", "server", "mcp"];
    writeFileSync(
        join(project, "dooc.yaml"),
        "document:\n  title: Handbook\n  url: home.md\n  children:\n" +
            names.map((name) => `    - document: {title: ${name}, url: ${name}.md}\n`).join(""),
    );
    writeFileSync(join(project, "home.md"), "Handbook home.\n");
    for (const name of names) writeFileSync(join(project, `${name}.md`), `Document for ${name}.\n`);
    const url = await start("reader", "node", project);
    await open(page, url, false);
    for (const name of names) {
        await page.locator(`#nav-docs a[title="${name}"]`).click();
        await page.waitForURL((url) => url.pathname === `/${name}`);
        await page.reload();
        await page
            .locator("main article")
            .filter({ hasText: `Document for ${name}.` })
            .waitFor();
    }
});

browserTest("Root document header navigation and title editing", async (page) => {
    const project = join(root, "root-header");
    mkdirSync(project);
    writeFileSync(
        join(project, "dooc.yaml"),
        "document:\n  title: Handbook\n  url: cover.md\n  children:\n    - document:\n        title: Guide\n        url: guide.md\n",
    );
    writeFileSync(join(project, "cover.md"), "# Authored heading\n\nWelcome to the handbook.\n");
    writeFileSync(join(project, "guide.md"), "Read the guide.\n");
    for (const product of ["editor", "reader"]) {
        const url = await start(product, "node", project);
        await open(page, `${url}?lang=eng`, product === "editor");
        assert.deepEqual(await page.locator("main h1").allTextContents(), ["Authored heading"]);
        await page.locator('#site-title.cur[aria-current="page"]').waitFor();
        assert.equal(
            new URL(await page.locator("#site-title").getAttribute("href"), url).pathname,
            "/",
        );
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Guide$/ })
            .click();
        await page.locator("#site-title:not(.cur):not([aria-current])").waitFor();
        await page.locator("#site-title").press("Enter");
        await page.locator('#site-title.cur[aria-current="page"]').waitFor();
        await page.waitForFunction(() =>
            document.querySelector("main")?.textContent.includes("Welcome to the handbook"),
        );
        assert.equal(await page.locator("#nav-groups a.cur").count(), 0);
        assert.equal(new URL(page.url()).searchParams.get("lang"), "eng");
        if (product !== "editor") continue;
        await page.locator("#site-title").press("F2");
        const input = page.locator('#site-title input[name="title"]');
        await input.fill("Cancelled title");
        await input.click();
        assert.equal(await page.locator("#site-title").getAttribute("href"), null);
        await input.press("Escape");
        assert.equal(await page.locator("#site-title").textContent(), "Handbook");
        await page.locator("#site-title").press("F2");
        await input.fill("Updated handbook");
        await input.press("Enter");
        await page
            .locator("#site-title[href]")
            .filter({ hasText: /^Updated handbook$/ })
            .waitFor();
        assert.equal(await page.locator("#site-title").getAttribute("aria-current"), "page");
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Guide$/ })
            .click();
        await page.locator("#site-title:not(.cur)").waitFor();
        await page.locator("#site-title").dblclick();
        await input.press("Escape");
        await page.locator('#site-title.cur[aria-current="page"]').waitFor();
    }
});

browserTest(
    "Page validation runs by shortcut and automatically without manual buttons",
    async (page) => {
        const project = join(root, "validation-controls");
        mkdirSync(project);
        writeFileSync(join(project, "dooc.yaml"), "document: { title: Guide, url: guide.md }\n");
        writeFileSync(join(project, "guide.md"), "Original body.\n");
        await open(page, await start("editor", "node", project));
        await page.evaluate(() => {
            const connection = window.__doocConnections.items.get(window.__doocConnections.active);
            const fetch = connection.fetch;
            window.validations = [];
            connection.fetch = async (input, init) => {
                const response = await fetch(input, init);
                if (new URL(input, location.href).pathname.endsWith("/api/code-tool")) {
                    const request = JSON.parse(init.body);
                    if (response.ok && request.action === "validate")
                        window.validations.push(request.body);
                }
                return response;
            };
        });
        const editor = page.locator("#cm .cm-content");
        await editor.press("Shift+Alt+f");
        await page.waitForFunction(() => window.validations.length === 1);
        const gear = page.locator("#gear > button");
        await gear.click();
        assert.equal(await page.getByRole("button", { name: "Validate and apply" }).count(), 0);
        await page.locator("#opt-autovalidate").check();
        await gear.click();
        await editor.press("Control+End");
        await page.keyboard.insertText("Check automatically.");
        await page.waitForFunction(() =>
            window.validations.some((body) => body.includes("Check automatically.")),
        );
    },
);

browserTest("Save messages appear only on failure and clear after retry", async (page) => {
    const project = join(root, "save-feedback");
    mkdirSync(project);
    writeFileSync(join(project, "dooc.yaml"), "document:\n  title: Guide\n  url: guide.md\n");
    writeFileSync(join(project, "guide.md"), "Original body.\n");
    await open(page, `${await start("editor", "node", project)}?lang=eng`);
    const gear = page.locator("#gear > button");
    const save = page.locator("#save");
    const auto = page.locator("#opt-autosave");
    assert.equal(await save.isVisible(), false);
    assert.equal(await auto.isChecked(), true);
    assert.equal(await page.locator("#validate, .cm-textfile-validate").count(), 0);
    await gear.click();
    await auto.uncheck();
    assert.equal(await save.isVisible(), true);
    await page.reload();
    await save.waitFor();
    assert.equal(await auto.isChecked(), false);
    const editor = page.locator("#cm .cm-content");
    await page.evaluate(() => {
        const connection = window.__doocConnections.items.get(window.__doocConnections.active);
        const fetch = connection.fetch;
        connection.fetch = (input, init) => {
            const path = new URL(input, location.href).pathname;
            if (path.endsWith("/api/render")) window.previewRequest = JSON.parse(init.body);
            if (path.endsWith("/api/save")) {
                window.saveRequest = JSON.parse(init.body);
                return Promise.resolve(Response.json({ error: "Disk full" }, { status: 503 }));
            }
            return fetch(input, init);
        };
        window.restoreSaveFetch = () => {
            connection.fetch = fetch;
        };
    });
    await editor.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\nEdited body.");
    await page.waitForFunction(() => window.previewRequest?.body.includes("Edited body."));
    assert.deepEqual(await page.evaluate(() => Object.keys(window.previewRequest).sort()), [
        "body",
        "file",
        "textfiles",
    ]);
    assert.equal(await page.locator("#status").textContent(), "");
    await page.locator("#save").click();
    await page.locator("#status.err").filter({ hasText: "Disk full" }).waitFor();
    assert.equal(await page.evaluate(() => window.saveRequest.baseRaw), "Original body.\n");
    assert.equal(readFileSync(join(project, "guide.md"), "utf8"), "Original body.\n");
    await editor.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\nKept after failure.");
    assert.match(await page.locator("#status.err").textContent(), /Disk full/);
    await page.evaluate(() => window.restoreSaveFetch());
    await page.locator("#save").click();
    await page.waitForFunction(() => document.getElementById("save").dataset.state === "saved");
    assert.equal(await page.locator("#status").textContent(), "");
    assert.equal(await page.locator("#status.err").count(), 0);
    assert.match(readFileSync(join(project, "guide.md"), "utf8"), /Kept after failure/);
    await editor.press("Control+End");
    await page.keyboard.insertText("\nSave when enabled.");
    await gear.click();
    await auto.check();
    assert.equal(await save.isVisible(), false);
    await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
    assert.match(readFileSync(join(project, "guide.md"), "utf8"), /Save when enabled/);
    await page.reload();
    await editor.waitFor();
    assert.equal(await auto.isChecked(), true);
    assert.equal(await save.isVisible(), false);
});

browserTest("Uploaded SVG previews load automatically in the editor and reader", async (page) => {
    const project = join(root, "uploaded-preview");
    mkdirSync(project);
    writeFileSync(join(project, "dooc.yaml"), "document:\n  title: Uploads\n  url: guide.md\n");
    writeFileSync(join(project, "guide.md"), "![Uploaded SVG](files/svg/uploaded.svg)\n");
    await open(page, await start("editor", "node", project));
    await page.evaluate(() => {
        window.uploadDocument = document;
    });
    await page.locator("#nav-files").evaluate((target) => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><!--${"x".repeat(100_001)}--><rect id="uploaded-shape" width="400" height="240" fill="#356cab"/></svg>`;
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([svg], "uploaded.svg", { type: "image/svg+xml" }));
        target.dispatchEvent(
            new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }),
        );
    });
    const placement = page.getByRole("dialog", { name: "Add files" });
    await placement.getByLabel("Destination folder").fill("files/svg");
    await placement.getByRole("button", { name: "Add files" }).click();
    const frame = page.frameLocator('iframe[data-doc-figure-frame="svg"]:visible');
    await frame.locator("#uploaded-shape").waitFor();
    assert.equal(await page.evaluate(() => window.uploadDocument === document), true);
    assert.equal(await page.locator("[data-figure-preview] > button:visible").count(), 0);
    assert(
        readFileSync(join(project, "files/svg/uploaded.svg"), "utf8").includes("uploaded-shape"),
    );
    await open(page, await start("reader", "node", project), false);
    await frame.locator("#uploaded-shape").waitFor();
    assert.equal(await page.locator("[data-figure-preview] > button:visible").count(), 0);
});

browserTest(
    "File drops resolve identical sources by path and preserve cancelled imports",
    async (page) => {
        const project = join(root, "file-placement");
        mkdirSync(join(project, "brand"), { recursive: true });
        mkdirSync(join(project, "archive"));
        writeFileSync(
            join(project, "dooc.yaml"),
            "system: { files: { upload_directory: inbox } }\ndocument: { title: Field notes, url: guide.md }\n",
        );
        writeFileSync(join(project, "guide.md"), "# Field notes\n");
        const svg = '<svg viewBox="0 0 24 12"><circle r="4"/></svg>';
        for (const folder of ["archive", "brand"])
            writeFileSync(join(project, folder, "mark.svg"), svg);
        await open(page, await start("editor", "node", project));
        const drop = (target, files) =>
            target.evaluate((el, entries) => {
                const dataTransfer = new DataTransfer();
                for (const [name, text] of entries) dataTransfer.items.add(new File([text], name));
                el.dispatchEvent(
                    new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }),
                );
            }, files);
        await drop(page.locator("#site-icon-slot"), [["mark.svg", svg]]);
        const review = page.getByRole("dialog", { name: "Add files" });
        const choose = review.getByLabel("Use existing path for mark.svg");
        await choose.waitFor();
        assert.equal(await choose.inputValue(), "");
        await review.getByRole("button", { name: "Add files" }).click();
        assert.equal(await review.isVisible(), true);
        await choose.selectOption("brand/mark.svg");
        await review.getByRole("button", { name: "Add files" }).click();
        await page
            .locator('#site-icon-slot img[data-theme-variant="light"][src]')
            .waitFor({ state: "attached" });
        assert.equal(
            parse(readFileSync(join(project, "dooc.yaml"), "utf8")).document.icon.light,
            "brand/mark.svg",
        );
        assert.equal(readFileSync(join(project, "brand/mark.svg"), "utf8"), svg);
        const external = ["outside.md", "External draft"];
        await drop(page.locator("#nav-tools"), [external]);
        await review.getByLabel("Destination folder").fill("incoming/new");
        await review.getByRole("button", { name: "Cancel" }).click();
        assert.equal(existsSync(join(project, "incoming")), false);
        assert.equal(existsSync(join(project, "files")), false);
        await page.locator("#nav-files a").click();
        await drop(page.locator("#files-manager:visible"), [external]);
        assert.equal(await review.getByLabel("Destination folder").inputValue(), "inbox");
        await review.getByRole("button", { name: "Cancel" }).click();
        assert.equal(existsSync(join(project, "inbox")), false);
        await drop(page.locator("#nav-tools"), [
            ["guide.md", "# Field notes\n"],
            external,
            ["tides.csv", "Height\n1.8\n"],
        ]);
        await review.getByLabel("Folder for tides.csv").fill("data");
        await review.getByRole("button", { name: "Add files" }).click();
        await page.locator('#files-manager button[aria-label="inbox"]').waitFor();
        assert.equal(readFileSync(join(project, "data/tides.csv"), "utf8"), "Height\n1.8\n");
        assert.equal(readFileSync(join(project, "inbox/outside.md"), "utf8"), external[1]);
        assert.equal(existsSync(join(project, "inbox/guide.md")), false);
        await drop(page.locator("#nav-docs"), [external]);
        await page.locator("#nav-docs .nav-link").filter({ hasText: "outside" }).waitFor();
        assert.equal(
            parse(readFileSync(join(project, "dooc.yaml"), "utf8")).document.children[0].document
                .url,
            "inbox/outside.md",
        );
        await page.locator("#site-icon-slot .nav-icon-pick").click();
        const picker = page.getByRole("dialog", { name: "Choose an icon" });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme: "dark" });
        await picker.getByRole("searchbox").fill("brand");
        assert.equal(await picker.locator(".icon-picker-grid button:visible").count(), 1);
        assert.equal(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
        // Keywords find a standard icon, which is copied into the workspace and referenced.
        await picker.getByRole("searchbox").fill("handbook");
        await picker.getByRole("button", { name: "book-open", exact: true }).click();
        await review.getByLabel("Destination folder").fill("icons-used");
        await review.getByRole("button", { name: "Add files" }).click();
        await page.waitForFunction(() => !document.querySelector("dialog[open]"));
        const siteIcon = () =>
            JSON.stringify(parse(readFileSync(join(project, "dooc.yaml"), "utf8")).document.icon);
        for (let i = 0; i < 50 && !siteIcon().includes("icons-used/book-open.svg"); i++)
            await page.waitForTimeout(100);
        assert.match(siteIcon(), /icons-used\/book-open\.svg/);
        assert.match(readFileSync(join(project, "icons-used/book-open.svg"), "utf8"), /Lucide/);
    },
);

browserTest("Document link titles, gestures and external confirmations", async (page) => {
    const project = join(root, "document-links");
    mkdirSync(join(project, "child"), { recursive: true });
    writeFileSync(
        join(project, "dooc.yaml"),
        `document:
  title: Linked handbook
  children:
    - document:
        title: Guide
        url: guide.md
    - document:
        title: Reference
        url: child/dooc.yaml
    - document:
        title: Website
        url: https://example.test/site?a=1&b=2
        icon: web.svg
    - document:
        title: Notes
        url: notes.txt
    - document:
        title: Guide shortcut
        url: /guide
    - document:
        title: First page
        url: redirect:first
        children:
          - document:
              title: First child
              url: first.md
`,
    );
    writeFileSync(join(project, "guide.md"), "Guide body.\n");
    writeFileSync(join(project, "notes.txt"), "A local file preview.\n");
    writeFileSync(join(project, "first.md"), "First child body.\n");
    writeFileSync(
        join(project, "child/dooc.yaml"),
        "document:\n  title: Reference\n  url: guide.md\n",
    );
    writeFileSync(join(project, "child/guide.md"), "Child guide.\n");
    writeFileSync(
        join(project, "web.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>',
    );
    let frameReady = Promise.resolve();
    await page.context().route("https://example.test/**", async (route) => {
        await frameReady;
        await route.fulfill({
            contentType: "text/html",
            body: readFileSync(new URL("../fixtures/iframe.html", import.meta.url), "utf8"),
        });
    });
    const website = () => page.locator("#nav-groups a").filter({ hasText: /^Website$/ });
    const confirm = () => page.getByRole("dialog", { name: "Open externally?" });
    const embedded = async () => {
        await page
            .frameLocator("main iframe.document-web-frame")
            .getByRole("heading", { name: "Iframe test page" })
            .waitFor();
        assert.equal(await confirm().count(), 0);
        assert.equal(await page.locator(".document-web-notice:visible").count(), 0);
        assert.equal(await page.locator("[data-web-open]:visible").count(), 0);
        assert.equal(await page.locator("#sidebar").isVisible(), true);
        assert.equal(
            await page.locator("main .page-actions:visible, main .pane-actions:visible").count(),
            0,
        );
        const bounds = await page.locator("main iframe.document-web-frame").evaluate((frame) => {
            const pane = frame.closest(".preview-pane, main");
            const sidebar = document.querySelector("#sidebar");
            const sidebarRect = sidebar.getBoundingClientRect();
            return {
                frame: frame.getBoundingClientRect().toJSON(),
                pane: pane.getBoundingClientRect().toJSON(),
                sidebarVisible: sidebar.contains(
                    document.elementFromPoint(sidebarRect.left + sidebarRect.width / 2, 18),
                ),
                border: getComputedStyle(frame).borderWidth,
                overflow:
                    pane.scrollWidth > pane.clientWidth || pane.scrollHeight > pane.clientHeight,
            };
        });
        for (const edge of ["left", "top", "right", "bottom"])
            assert.ok(
                Math.abs(bounds.frame[edge] - bounds.pane[edge]) < 1,
                `Iframe fills the pane at ${edge}`,
            );
        assert.equal(bounds.border, "0px");
        assert.equal(bounds.sidebarVisible, true, "The iframe does not cover the sidebar");
        assert.equal(bounds.overflow, false, "The embedding pane adds no scrolling area");
    };
    const jump = async (action) => {
        const popup = page.context().waitForEvent("page");
        await action();
        const tab = await popup;
        await tab.waitForURL("https://example.test/site?a=1&b=2");
        assert.equal(await tab.evaluate(() => window.opener), null);
        await tab.close();
    };
    for (const product of ["editor", "reader"]) {
        const url = await start(product, "node", project);
        await open(page, url, product === "editor");
        await website().waitFor();
        assert.equal(await page.locator(".document-kind").count(), 0);
        for (const selector of ["#nav-groups a", "main .idx a"])
            for (const [title, linked] of [
                ["Website", true],
                ["Reference", true],
                ["Guide shortcut", true],
                ["First page", true],
                ["Guide", false],
                ["Notes", false],
            ]) {
                const label = page
                    .locator(selector)
                    .filter({ hasText: new RegExp(`^${title}$`) })
                    .locator(".nav-label, .document-card-label");
                assert.equal(
                    await label.evaluate((element) =>
                        getComputedStyle(element).textDecorationLine.includes("underline"),
                    ),
                    linked,
                    `${selector}: ${title}`,
                );
            }
        const linkColor = await website()
            .locator(".nav-label")
            .evaluate((element) => getComputedStyle(element).color);
        const pageColor = await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Guide$/ })
            .locator(".nav-label")
            .evaluate((element) => getComputedStyle(element).color);
        assert.notEqual(linkColor, pageColor);
        const address = page.url();
        await jump(() => website().click({ button: "middle" }));
        await jump(() => website().click({ modifiers: ["Control"] }));
        await jump(() => website().click({ modifiers: ["Meta"] }));
        assert.equal(page.url(), address);
        await page.evaluate(() => {
            const state = globalThis.__doocConnections;
            const connection = state.items.get(state.active);
            const fetch = connection.fetch;
            connection.fetch = (input, init) => {
                if (new URL(input, location.href).pathname !== "/api/frame-policy")
                    return fetch(input, init);
                return new Promise((resolve) => {
                    window.denyFrame = () => {
                        connection.fetch = fetch;
                        resolve(Response.json({ blocked: true }));
                    };
                });
            };
        });
        let releaseFrame;
        frameReady = new Promise((resolve) => {
            releaseFrame = resolve;
        });
        await page.clock.install();
        await website().click();
        await page.locator(".document-web-frame").waitFor();
        assert.equal(await page.locator("[data-web-open]:visible").count(), 0);
        assert.equal(await confirm().count(), 0);
        await page.clock.fastForward(12_001);
        await page.getByText("This website has not loaded.", { exact: true }).waitFor();
        assert.equal(await page.locator("[data-web-open]:visible").count(), 0);
        assert.equal(await confirm().count(), 0);
        releaseFrame();
        frameReady = Promise.resolve();
        await embedded();
        if (product === "editor") assert.equal(await page.locator("#panel").isVisible(), true);
        assert.match(new URL(page.url()).pathname, /\/Website$/);
        const iconRow = website().locator("..");
        const customIcon = iconRow.locator(".doc-icon-frame img");
        assert.equal(
            await customIcon.evaluate((element) => getComputedStyle(element).visibility),
            "visible",
            "Selecting a page preserves its original SVG image",
        );
        assert.equal(await iconRow.locator(".document-kind").count(), 0);
        assert.equal(
            await page.locator(".document-web-frame").getAttribute("sandbox"),
            "allow-scripts allow-forms allow-popups",
        );
        await page.locator(".document-web-frame").dispatchEvent("error");
        await page.getByText("This website could not be loaded.", { exact: true }).waitFor();
        assert.equal(await page.locator("[data-web-open]:visible").count(), 0);
        assert.equal(await confirm().count(), 0);
        await page.evaluate(() => window.denyFrame());
        await confirm().waitFor();
        await confirm().getByRole("button", { name: "Cancel", exact: true }).click();
        assert.match(new URL(page.url()).pathname, /\/Website$/);
        await page.locator("[data-web-open]").click();
        await jump(() =>
            confirm().getByRole("button", { name: "Open externally", exact: true }).click(),
        );
        await page.locator("#site-title").click();
        await page.waitForURL((current) => current.pathname === new URL(url).pathname);
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Notes$/ })
            .click();
        await page.getByText("A local file preview.", { exact: true }).waitFor();
        await page.locator("#site-title").click();
        await page.waitForURL((current) => current.pathname === new URL(url).pathname);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator("#sidebar-toggle").click();
        await page.locator("body:not(.sidebar-closed)").waitFor();
        await website().click();
        await embedded();
        assert.match(new URL(page.url()).pathname, /\/Website$/);
        await page.reload();
        await embedded();
        await page.setViewportSize({ width: 1440, height: 1000 });
    }
    for (const mode of ["static", "network"]) {
        const result = await buildBundle(project, {
            format: "html",
            urlPreview: mode === "network" ? "network" : "embed",
        });
        const file = join(root, `links-${mode}.html`);
        writeFileSync(file, result.data);
        await page.goto(pathToFileURL(file).href);
        await website().click();
        if (mode === "static") {
            await confirm().waitFor();
            assert.equal(await page.locator(".document-web-frame").count(), 0);
            await jump(() =>
                confirm().getByRole("button", { name: "Open externally", exact: true }).click(),
            );
        } else {
            await embedded();
            assert.equal(new URL(page.url()).hash, "#/Website");
            await jump(() => website().click({ button: "middle" }));
            await page.setViewportSize({ width: 390, height: 844 });
            await embedded();
            await page.reload();
            await embedded();
        }
    }
});

browserTest("Sidebar Markdown imports, insertion previews and inline editor links", (page) =>
    testSidebarMarkdown(page, root, start, open),
);

browserTest("Sidebar Markdown opens a device file in a browser workspace", (page) =>
    testWebSidebarMarkdown(page, urls.web),
);

browserTest(
    "Inline Markdown editing stays stable during newlines, autosave and file reloads",
    async (page) => {
        const project = join(root, "inline-markdown");
        mkdirSync(project);
        writeFileSync(join(project, "dooc.yaml"), "document: {title: Home, url: home.md}\n");
        writeFileSync(join(project, "home.md"), "![](part.md)\n\n![](part.md)\n");
        const file = join(project, "part.md");
        const original = "# Embedded title\n\nFirst paragraph.";
        writeFileSync(file, original);
        await open(page, await start("editor", "node", project));
        await page
            .locator('.cm-textfile-controls[data-file="part.md"] .cm-inline-fold')
            .first()
            .click();
        const widgets = page.locator('.cm-textfile[data-file="part.md"]');
        const editor = widgets.first().locator(".cm-content");
        const previews = page.locator('main dooc-file-view[data-file="part.md"]');
        const heading = previews.first().getByRole("heading", { name: "Embedded title" });
        await editor.focus();
        await page.keyboard.press("Control+End");
        const firstLine = await editor.locator(".cm-line").first().elementHandle();
        const firstHeading = await heading.elementHandle();
        await widgets
            .first()
            .locator(".cm-textfile-status")
            .evaluate((status) => {
                new MutationObserver(() => {
                    if (!status.hidden) status.dataset.shownAfterLoad = "true";
                }).observe(status, { attributes: true, attributeFilter: ["hidden"] });
            });
        await page.keyboard.press("Enter");
        await page.keyboard.press("Enter");
        await page.waitForFunction(async (expected) => {
            const viewers = document.querySelectorAll(
                'main dooc-file-view[data-file="part.md"] > dooc-viewer-markdown',
            );
            return (
                viewers.length === 2 &&
                (await Promise.all([...viewers].map((viewer) => viewer.file.text()))).every(
                    (raw) => raw === expected,
                )
            );
        }, `${original}\n\n`);
        assert(await heading.evaluate((node, before) => node === before, firstHeading));
        const line = "Another paragraph.";
        await page.keyboard.insertText(line);
        await previews.last().getByText(line, { exact: true }).waitFor();
        await widgets.last().locator(".cm-line").filter({ hasText: line }).waitFor();
        await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
        assert.equal(readFileSync(file, "utf8"), `${original}\n\n${line}`);
        assert(await editor.evaluate((node) => document.activeElement === node));
        assert(
            await editor
                .locator(".cm-line")
                .first()
                .evaluate((node, before) => node === before, firstLine),
        );
        writeFileSync(file, `${original}\n\nAn external edit.\n`);
        await previews.last().getByText("An external edit.", { exact: true }).waitFor();
        await editor.locator(".cm-line").filter({ hasText: "An external edit." }).waitFor();
        assert.equal(await widgets.first().locator("[data-shown-after-load]").count(), 0);

        await page.locator("#gear > button").click();
        await page.locator("#opt-autosave").uncheck();
        await editor.press("Control+End");
        await page.keyboard.insertText("Manual inline edit.");
        await page.locator('#save[data-state="pending"]').click();
        await page.locator('#save[data-state="saved"]').waitFor();
        assert.equal(
            readFileSync(file, "utf8"),
            `${original}\n\nAn external edit.\nManual inline edit.`,
        );
    },
);

injectedTests({
    "code-editing": ["testCodeEditing"],
    "link-preview": ["testLinkPreviews", "testOfflineLinkPreviews"],
    "nav-update": ["testNavUpdate"],
    "plugin-editing": ["testPluginEditing"],
    "resource-download": ["testResourceDownloads", "testDownloadBlock", "testResourceExpand"],
    "view-loading": ["testViewLoading"],
});
