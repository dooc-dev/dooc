import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { parse } from "yaml";
import { compileSite } from "../../dist/engine/compiler/compile.js";
import { buildBundle } from "../../dist/server/build.js";

export async function testDocumentDownload(page, root, start, open, publication) {
    const project = join(root, `download-${publication}`);
    const write = (name, data) => {
        mkdirSync(dirname(join(project, name)), { recursive: true });
        writeFileSync(join(project, name), data);
    };
    write(
        "dooc.yaml",
        `system: {default_lang: eng}
document:
  title: Handbook
  url: ""
  children:
    - document:
        title: Guide
        url: guide.md
        children:
          - document: {title: Setup, url: setup.md}
    - document: {title: Notes, url: notes.md}
    - document: {title: Glossary, url: glossary.md}
    - document: {title: Internal, url: internal.md}
`,
    );
    write(
        "guide.md",
        "# Guide\n\n[Definition](glossary.md#word) and [attachment](files/note.txt)\n",
    );
    write("setup.md", "# Setup\n\nSetup only.\n");
    write("notes.md", "# Notes\n\nOther selected section.\n");
    write(
        "glossary.md",
        "# Word\n\n[Back to guide](guide.md) · [Examples](appendix.md#examples)\n\n![Nested](figures/frame.html)\n",
    );
    write("appendix.md", "# Examples\n\n[Widget](terms/widget.termth)\n");
    write("terms/widget.termth", "name: Widget\ndefinition: A portable example\n");
    write("figures/frame.html", '<!--fig\ntitle: Figure\n-->\n<div><img src="pixel.png"></div>');
    write(
        "figures/pixel.png",
        Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=",
            "base64",
        ),
    );
    write("files/note.txt", "Attachment contents\r\n");
    write("internal.md", "# Unrelated page\n\nUnselected private text.\n");
    if (publication) {
        const file = join(project, "reader.html");
        writeFileSync(
            file,
            (await buildBundle(project, { format: "html", download: "easy" })).data,
        );
        await open(page, pathToFileURL(file).href, false);
        await page.context().setOffline(true);
    } else await open(page, await start("editor", "node", project));
    const dialog = page.getByRole("dialog", { name: "Download document" });
    const toggle = (name) => dialog.getByRole("checkbox", { name, exact: true });
    const button = (name) => dialog.getByRole("button", { name, exact: true });
    const select = async (names) => {
        if (!(await dialog.isVisible()))
            await page.getByRole("button", { name: "Download page" }).click();
        await toggle("Select all").check();
        await toggle("Select all").uncheck();
        for (const name of names) await toggle(name).check();
    };
    const save = async (format) => {
        const [download] = await Promise.all([
            page.waitForEvent("download"),
            dialog.getByRole("button", { name: format, exact: true }).click(),
        ]);
        await dialog.locator("[data-format][aria-busy]").waitFor({ state: "detached" });
        assert.ok(await dialog.isVisible());
        return readFileSync(await download.path());
    };
    await select(["Guide"]);
    assert.equal(await dialog.getByRole("combobox").count(), 0);
    assert.equal(await dialog.getByRole("button", { name: "Format", exact: true }).count(), 0);
    assert.ok(await dialog.getByRole("button", { name: "HTML", exact: true }).isVisible());
    assert.ok(await dialog.getByRole("button", { name: "dooc ZIP", exact: true }).isVisible());
    assert.equal(await button("Markdown").count(), 0);
    assert.equal(await dialog.evaluate((card) => card.matches(":modal")), false);
    const icons = await dialog.locator(".dialog-actions [data-format]").evaluateAll((buttons) =>
        buttons.map((button) => ({
            format: button.dataset.format,
            icon: button.firstElementChild?.localName,
            text: [...button.childNodes].some(
                (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
            ),
            y: button.getBoundingClientRect().y,
        })),
    );
    assert.deepEqual(
        icons.map(({ format }) => format),
        ["html", "zip"],
    );
    assert.ok(icons.every(({ icon, text, y }) => icon === "svg" && !text && y === icons[0].y));
    const dragHandle = async (handle, dx, dy) => {
        const box = await handle.boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y + dy, { steps: 4 });
        await page.mouse.up();
    };
    const before = await dialog.boundingBox();
    await dragHandle(dialog.getByRole("button", { name: "Resize download card" }), -40, -35);
    const resized = await dialog.boundingBox();
    assert.ok(
        Math.abs(before.width - resized.width - 40) <= 1 &&
            Math.abs(before.height - resized.height - 35) <= 1,
    );
    await dragHandle(dialog.locator("[data-move]"), 12, 16);
    const moved = await dialog.boundingBox();
    assert.ok(Math.abs(moved.y - resized.y - 16) <= 1);
    await page.locator("#nav-docs").getByRole("link", { name: "Notes", exact: true }).click();
    await page
        .locator("#nav-docs a.cur")
        .filter({ hasText: /^Notes$/ })
        .waitFor();
    assert.ok(await dialog.isVisible());
    assert.ok(await toggle("Setup").isChecked());
    await toggle("Setup").uncheck();
    assert.ok(await toggle("Guide").evaluate((input) => input.indeterminate));
    const single = unzipSync(await save("dooc ZIP"));
    assert.deepEqual(
        Object.keys(single).sort(),
        [
            "dooc.yaml",
            "guide.md",
            "glossary.md",
            "appendix.md",
            "terms/widget.termth",
            "files/note.txt",
            "figures/frame.html",
            "figures/pixel.png",
        ].sort(),
    );
    const manifest = parse(new TextDecoder().decode(single["dooc.yaml"]));
    assert.equal(manifest.document.url, "guide.md");
    const reopened = join(project, "reopened");
    for (const [file, data] of Object.entries(single)) {
        mkdirSync(dirname(join(reopened, file)), { recursive: true });
        writeFileSync(join(reopened, file), data);
    }
    assert.deepEqual(compileSite(reopened).errors, []);
    if (!publication) {
        await page.evaluate(() => {
            const registry = globalThis.__doocConnections;
            const connection = registry.items.get(registry.active);
            const original = connection.fetch;
            const releases = new Map();
            window.downloadGate = {
                releases,
                restore: () => {
                    connection.fetch = original;
                },
            };
            connection.fetch = async (...args) => {
                if (!new URL(args[0], location.href).pathname.endsWith("/api/download/selection"))
                    return original(...args);
                const { format } = JSON.parse(args[1].body);
                const ok = await new Promise((resolve) => releases.set(format, resolve));
                releases.delete(format);
                return ok ? original(...args) : new Response(null, { status: 503 });
            };
        });
        const release = (format, ok = true) =>
            page.evaluate(
                ([format, ok]) => window.downloadGate.releases.get(format)(ok),
                [format, ok],
            );
        await button("HTML").click();
        await page.waitForFunction(() => window.downloadGate.releases.has("html"));
        assert.equal(await button("HTML").getAttribute("aria-busy"), "true");
        assert.equal(
            await button("HTML").evaluate((el) => getComputedStyle(el, "::after").animationName),
            "download-spin",
        );
        assert.ok(await button("dooc ZIP").isEnabled());
        assert.ok(await button("Cancel").isEnabled());
        assert.equal(await dialog.locator('[role="status"]').textContent(), "");
        await page.locator("#nav-docs").getByRole("link", { name: "Guide", exact: true }).click();
        await page
            .locator("#nav-docs a.cur")
            .filter({ hasText: /^Guide$/ })
            .waitFor();
        await select(["Notes"]);
        await button("dooc ZIP").click();
        await page.waitForFunction(() => window.downloadGate.releases.has("zip"));
        assert.equal(await dialog.locator('[aria-busy="true"]').count(), 2);
        await release("zip", false);
        await dialog.getByText("Download failed. Retry.", { exact: true }).waitFor();
        await button("dooc ZIP").click();
        await page.waitForFunction(() => window.downloadGate.releases.has("zip"));
        const [notes] = await Promise.all([page.waitForEvent("download"), release("zip")]);
        const archive = unzipSync(readFileSync(await notes.path()));
        assert.deepEqual(Object.keys(archive).sort(), ["dooc.yaml", "notes.md"]);
        assert.equal(await button("HTML").getAttribute("aria-busy"), "true");
        const [guide] = await Promise.all([page.waitForEvent("download"), release("html")]);
        assert.equal(guide.suggestedFilename(), "guide.html");
        assert.doesNotMatch(readFileSync(await guide.path(), "utf8"), /Other selected section/);
        await page.evaluate(() => window.downloadGate.restore());
        assert.ok(await dialog.isVisible());
    }
    await select(["Guide"]);
    await toggle("Setup").uncheck();
    const compactFile = join(project, "compact.html");
    writeFileSync(compactFile, await save("HTML"));
    const compact = await page.context().newPage();
    await compact.goto(pathToFileURL(compactFile).href);
    assert.equal(await compact.locator("#sidebar, .page-actions").count(), 0);
    await compact.getByRole("link", { name: "Definition" }).click();
    await compact.getByRole("heading", { name: "Word" }).waitFor();
    await compact.close();
    await select(["Notes", "Guide"]);
    await toggle("Setup").uncheck();
    const multi = unzipSync(await save("dooc ZIP"));
    const multiRoot = parse(new TextDecoder().decode(multi["dooc.yaml"])).document;
    assert.equal(multiRoot.url, "");
    assert.deepEqual(
        multiRoot.children.map(({ document }) => document.title),
        ["Guide", "Notes", "References"],
    );
    await select(["Guide", "Notes"]);
    await toggle("Setup").uncheck();
    const html = (await save("HTML")).toString();
    assert.doesNotMatch(html, /Unselected private text|Setup only/);
    const file = join(project, "selection.html");
    writeFileSync(file, html);
    const reader = await page.context().newPage();
    await reader.goto(pathToFileURL(file).href);
    assert.equal(await reader.title(), "Table of contents");
    assert.deepEqual(
        await reader.locator("article:visible [data-library=toc] a").allTextContents(),
        ["Guide", "Notes"],
    );
    const nav = reader.locator("#sidebar");
    assert.ok(await nav.isVisible());
    assert.equal(await nav.locator("#site-title").innerText(), "Table of contents");
    assert.deepEqual(await nav.locator("#nav-docs > .nav-item > .nav-row > a").allTextContents(), [
        "Guide",
        "Notes",
        "References",
    ]);
    await reader.locator("#sidebar-toggle").click();
    assert.equal(await reader.locator("#sidebar-toggle").getAttribute("aria-expanded"), "false");
    await reader.locator("#sidebar-toggle").press("Enter");
    await reader.locator('#sidebar-toggle[aria-expanded="true"]').waitFor();
    await nav.getByRole("link", { name: "Notes", exact: true }).click();
    const note = reader
        .locator("main article:visible")
        .getByText("Other selected section.", { exact: true });
    await note.waitFor();
    assert.equal(await nav.locator('[aria-current="page"]').innerText(), "Notes");
    await reader.goBack();
    await reader.keyboard.press("Control+f");
    await reader.locator("#doc-search-input").fill("Other selected section");
    await reader.getByRole("option").filter({ hasText: "Notes" }).first().click();
    await note.waitFor();
    await reader.getByRole("button", { name: "Close search" }).click();
    await reader.goBack();
    await reader
        .locator("article:visible")
        .getByRole("link", { name: "Guide", exact: true })
        .click();
    const [attachment] = await Promise.all([
        reader.waitForEvent("download"),
        reader.getByRole("link", { name: "attachment" }).click(),
    ]);
    assert.equal(readFileSync(await attachment.path(), "utf8"), "Attachment contents\r\n");
    await reader.getByRole("link", { name: "Definition" }).click();
    await reader.locator("main article #word").waitFor();
    assert.equal(await nav.locator('[aria-current="page"]').innerText(), "Glossary");
    const embedded = reader.locator("article:visible iframe[data-doc-figure-frame]");
    await embedded.contentFrame().locator("img").waitFor();
    assert.ok(
        await embedded
            .contentFrame()
            .locator("img")
            .evaluate(
                (img) =>
                    img.src.startsWith("data:image/png;base64,") &&
                    img.complete &&
                    img.naturalWidth > 0,
            ),
    );
    await reader
        .locator("article:visible")
        .getByRole("link", { name: "Examples", exact: true })
        .click();
    await reader.locator("main article #examples").waitFor();
    await reader.getByRole("link", { name: "Widget", exact: true }).first().click();
    await reader
        .locator("article:visible .term-definition")
        .getByText("A portable example")
        .waitFor();
    await reader.goBack();
    await reader.goBack();
    await reader.getByRole("link", { name: "Back to guide" }).click();
    await reader.waitForFunction(() => document.title === "Guide");
    await reader.close();
    await select(["Guide"]);
    const branchFile = join(project, "branch.html");
    writeFileSync(branchFile, await save("HTML"));
    const branch = await page.context().newPage();
    await branch.goto(pathToFileURL(branchFile).href);
    assert.equal(await branch.locator("#site-title").innerText(), "Guide");
    await branch.locator("#nav-docs").getByRole("link", { name: "Setup", exact: true }).click();
    await branch.getByText("Setup only.", { exact: true }).waitFor();
    await branch.locator("#site-title").click();
    await branch.locator("main article #guide").waitFor();
    await branch.close();
}
