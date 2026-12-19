import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse, stringify } from "yaml";
import { toggleSplitView } from "./editor-layout.mjs";

const project = (root, name, config, files) => {
    const dir = join(root, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "dooc.yaml"), stringify(config));
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), text);
    }
    return dir;
};
const noAutoSave = async (page) =>
    page.addInitScript(() => localStorage.setItem("docs-edit:autosave", "0"));
export async function testRootContents(page, root, start, open) {
    const dir = project(
        root,
        "root-contents",
        {
            document: {
                title: "Handbook",
                url: "",
                children: [
                    {
                        document: {
                            title: "Guide",
                            url: "guide.md",
                            children: [
                                {
                                    document: {
                                        title: "Setup",
                                        url: "setup.md",
                                        children: [
                                            { document: { title: "Linux", url: "linux.md" } },
                                        ],
                                    },
                                },
                            ],
                        },
                    },
                ],
            },
        },
        {
            "guide.md": "![Chapter contents](guide.md?library=toc&recursive=false)",
            "setup.md": "# Setup",
            "linux.md": "# Linux",
        },
    );
    const url = await start("editor", "node", dir);
    await open(page, url);
    const selectedToc = 'main [data-library="toc"]:not(.reading-neighbors *)';
    const contents = page.locator(`${selectedToc}:visible`).last();
    await contents.getByRole("link", { name: "Linux" }).waitFor();
    assert.equal(await contents.locator("ul ul a").count(), 1);
    const footer = page.locator("#nav-tools");
    const top = (await footer.boundingBox()).y;
    const collapse = page.locator("[data-nav-root-toggle]");
    while ((await collapse.getAttribute("aria-expanded")) !== "false") await collapse.click();
    assert(Math.abs((await footer.boundingBox()).y - top) < 2);
    await collapse.click();
    const pencil = page.locator("[data-root-source]");
    const dialog = page.getByRole("dialog", { name: "Edit root page" });
    const save = () => dialog.getByRole("button", { name: "Save", exact: true }).click();
    await pencil.click();
    await dialog.getByRole("checkbox").uncheck();
    await save();
    await page.waitForFunction(
        (selector) =>
            [...document.querySelectorAll(selector)].some(
                (el) => el.checkVisibility() && el.querySelectorAll("a").length === 1,
            ),
        selectedToc,
    );
    await contents.getByRole("link", { name: "Guide" }).click();
    await contents.getByRole("link", { name: "Setup" }).waitFor();
    assert.equal(await contents.getByRole("link").count(), 1);
    await pencil.click();
    await dialog.getByLabel("Root page content").selectOption("markdown");
    await dialog.getByLabel("Markdown file").fill("intro.md");
    await save();
    await page.waitForFunction(
        () => location.pathname.endsWith("/") && !!document.querySelector("#cm .cm-content"),
    );
    assert.equal(await contents.count(), 0);
    const editor = page.locator("#cm .cm-content");
    await editor.fill("# Welcome");
    await editor.press("Control+s");
    await page.waitForFunction(() => document.querySelector("#save")?.dataset.state === "saved");
    assert.match(readFileSync(join(dir, "intro.md"), "utf8"), /Welcome/);
    await pencil.click();
    await dialog.getByLabel("Root page content").selectOption("url");
    await dialog.getByLabel("URL", { exact: true }).fill("/guide");
    await save();
    await page.waitForURL(/\/guide(?:[?#]|$)/);
    assert.match(readFileSync(join(dir, "intro.md"), "utf8"), /Welcome/);
    await open(page, new URL("_library/toc", url).href);
    const library = page.locator("[data-toc-library]:visible");
    await library.getByLabel("Page or manifest file").selectOption("guide.md");
    assert.equal(await library.locator("[data-toc-results] a").count(), 2);
    await library.getByLabel("Include all descendants").uncheck();
    assert.equal(await library.locator("[data-toc-results] a").count(), 1);
    assert.equal(
        await library.locator("[data-toc-embed]").textContent(),
        "![](guide.md?library=toc&recursive=false)",
    );
}

export async function testPanelResizeFocus(page, root, start, open) {
    const dir = project(
        root,
        "panel-resize",
        { document: { title: "Guide", url: "guide.md" } },
        {
            "guide.md": "![Embedded preview](figure.html)",
            "figure.html": "<p>Embedded preview</p>",
        },
    );
    await open(page, await start("editor", "node", dir));
    const preview = page.locator('main iframe[data-doc-figure-frame="html"]');
    await preview.waitFor();
    const editor = page.locator("#cm .cm-content");
    for (const [panelId, handleId, direction, key] of [
        ["sidebar", "sidebar-resize", 1, "docs:sidebar-width"],
        ["panel", "resize", -1, "docs-edit:panelw"],
    ]) {
        const panel = page.locator(`#${panelId}`);
        const width = async () => (await panel.boundingBox()).width;
        const initial = await width();
        const box = await page.locator(`#${handleId}`).boundingBox();
        const x = box.x + box.width / 2;
        const move = (offset) => page.mouse.move(x + direction * offset, box.y + 120);
        await move(0);
        await page.mouse.down();
        await move(10);
        assert.equal(await width(), initial + 10);
        await editor.focus();
        await move(70);
        assert.equal(await width(), initial + 70);
        await preview.focus();
        await move(30);
        assert.equal(await width(), initial + 30);
        await page.mouse.up();
        assert.equal(
            await page.evaluate((key) => Number(localStorage.getItem(key)), key),
            initial + 30,
        );

        await page.mouse.down();
        await move(50);
        await editor.focus();
        await page.keyboard.press("Escape");
        await move(80);
        await page.mouse.up();
        assert.equal(await width(), initial + 50);
        assert.equal(await page.locator("body.resizing").count(), 0);
    }

    // A dragged panel takes its room from the other one, down to that panel's minimum, instead
    // of stopping where the other panel happens to be.
    await page.setViewportSize({ width: 1100, height: 720 });
    const widths = () =>
        page.evaluate(() =>
            ["sidebar", "panel"].map((id) =>
                Math.round(document.getElementById(id).getBoundingClientRect().width),
            ),
        );
    const drag = async (handleId, offset) => {
        const box = await page.locator(`#${handleId}`).boundingBox();
        const x = box.x + box.width / 2;
        await page.mouse.move(x, box.y + 120);
        await page.mouse.down();
        await page.mouse.move(x + offset, box.y + 120, { steps: 6 });
        await page.mouse.up();
    };
    // The narrower window first fits both panels beside the page.
    await page.waitForFunction(
        () =>
            document.getElementById("sidebar").getBoundingClientRect().width +
                document.getElementById("panel").getBoundingClientRect().width <=
            1100 - 240,
    );
    const [sidebarBefore, panelBefore] = await widths();
    await drag("sidebar-resize", 150);
    const [sidebarWide, panelPushed] = await widths();
    assert.equal(sidebarWide, sidebarBefore + 150);
    assert.equal(panelPushed, 1100 - 240 - sidebarWide);
    assert(panelPushed < panelBefore && panelPushed >= 320);
    assert.equal(
        await page.evaluate(() => Math.round(Number(localStorage.getItem("docs-edit:panelw")))),
        panelPushed,
    );
    await drag("resize", -100);
    const [sidebarPushed, panelWide] = await widths();
    assert.equal(panelWide, panelPushed + 100);
    assert.equal(sidebarPushed, 1100 - 240 - panelWide);
    assert(sidebarPushed >= 200);
    // Both minimums hold: the page between the panels keeps its width.
    await drag("resize", -900);
    const [sidebarMin, panelMax] = await widths();
    assert.equal(sidebarMin, 200);
    assert.equal(panelMax, 1100 - 240 - 200);
}

export async function testEditorResizeRange(page, root, start, open) {
    const dir = project(
        root,
        "editor-resize-range",
        { document: { title: "Guide", url: "guide.md" } },
        { "guide.md": "# Guide\n" },
    );
    await page.setViewportSize({ width: 1920, height: 800 });
    await page.addInitScript(() => {
        if (!localStorage.getItem("docs-edit:panelw"))
            localStorage.setItem("docs-edit:panelw", "950");
    });
    const url = await start("editor", "node", dir);
    await open(page, url);
    const handle = page.locator("#resize");
    const panel = page.locator("#panel");
    const drag = async (offsets, expected = offsets) => {
        const box = await handle.boundingBox();
        const x = box.x + box.width / 2;
        await page.mouse.move(x, 120);
        await page.mouse.down();
        for (const [index, offset] of offsets.entries()) {
            await page.mouse.move(x + offset, 120);
            const actual = (await handle.boundingBox()).x - box.x;
            assert.ok(
                Math.abs(actual - expected[index]) <= 1,
                `Editor moved ${actual}px at pointer offset ${offset}px, expected ${expected[index]}px`,
            );
        }
        await page.mouse.up();
    };

    // A restored editor can grow past the old fixed cap and reverse in one gesture.
    assert.equal((await panel.boundingBox()).width, 950);
    await drag([-6, -120, -80]);
    await page.reload();
    await page.locator("#cm .cm-content").waitFor();
    assert.equal((await panel.boundingBox()).width, 1030);
    await handle.dblclick();

    // The initial layout must leave room to drag in both directions on a small desktop.
    await page.setViewportSize({ width: 935, height: 800 });
    await page.waitForFunction(() => document.getElementById("panel").offsetWidth < 500);
    await drag([-40, 40]);
    await page.locator("#sidebar-resize").dblclick();
    await handle.dblclick();

    // Docked search has already consumed the space beside the preview.
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.keyboard.press("Control+f");
    await page.locator(".search-dock").click();
    await page.locator("#doc-search.search-docked").waitFor();
    await drag([-40, 60]);
    assert.ok((await page.locator("main").boundingBox()).width >= 240);
    await page.locator(".search-close").click();

    // At this width, reserving 480px for two previews would lock the divider.
    await page.setViewportSize({ width: 904, height: 800 });
    await toggleSplitView(page);
    await page.locator("#preview-panes.split").waitFor();
    await drag([40, 0, -60, -100, -20]);

    // Reverse by just four pixels while the pointer is still beyond each limit.
    for (const [direction, limit] of [
        [1, 320],
        [-1, 904 - 240 - 200],
    ]) {
        const edge = (await panel.boundingBox()).width - limit;
        await drag([direction * 200, direction * 196], [edge, edge - direction * 4]);
        const width = limit + direction * 4;
        assert.equal((await panel.boundingBox()).width, width);
        assert.equal(
            await page.evaluate(() => Number(localStorage.getItem("docs-edit:panelw"))),
            width,
        );
    }
}

export async function testSidebarEditing(page, root, start, open) {
    const dir = project(
        root,
        "sidebar-editing",
        {
            document: {
                title: "Field notes",
                url: "home.md",
                children: [
                    {
                        document: {
                            title: "Coast",
                            url: "coast.md",
                            children: [{ document: { title: "Soundings", url: "soundings.md" } }],
                        },
                    },
                    { document: { title: "Log", url: "log.md" } },
                ],
            },
        },
        {
            "home.md": "# Expedition journal\n\nSampling notes.\n",
            "coast.md": "# Coast\n",
            "soundings.md": "# Soundings\n",
            "log.md": "# Log\n",
            "anchor.svg":
                '<svg viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#17645d"/><path d="M16 5v19m-7-7 7 7 7-7M12 10h8" fill="none" stroke="white" stroke-width="2"/></svg>',
        },
    );
    const url = await start("editor", "node", dir, [], true);
    await noAutoSave(page);
    await open(page, url);
    await page.evaluate(() => {
        window.editorSentinel = document.querySelector("#cm .cm-content");
    });
    const row = (title) =>
        page
            .locator("#nav-docs .nav-row")
            .filter({ has: page.locator("a", { hasText: new RegExp(`^${title}$`) }) });
    const coast = row("Coast");
    const disclosure = coast.locator(".nav-tree-toggle");
    const arrowX = (await disclosure.boundingBox()).x;
    const leaveRow = () => page.locator("#sidebar-head").hover();
    for (const item of [coast, row("Log")]) {
        const label = item.locator(".nav-label");
        await leaveRow();
        const idle = await label.boundingBox();
        if (await item.locator(".nav-tree-spacer").count()) {
            const box = await item.boundingBox();
            assert.ok(box.x + box.width - (idle.x + idle.width) < 4, "Leaf titles reach the edge");
        }
        await item.hover();
        const actions = item.locator(":scope > .nav-delete, :scope > .new");
        assert.deepEqual(await actions.evaluateAll((nodes) => nodes.map((el) => el.className)), [
            "nav-delete",
            "new",
        ]);
        assert.ok(
            idle.width - (await label.boundingBox()).width >=
                (await actions.first().boundingBox()).width * 2,
        );
        assert.equal((await disclosure.boundingBox()).x, arrowX);
    }
    await disclosure.click();
    await leaveRow();
    assert.equal(
        await coast.locator(".nav-delete").evaluate((el) => getComputedStyle(el).opacity),
        "0",
    );
    await coast.locator("a").press("Tab");
    assert.equal(await coast.locator(".nav-delete:focus-visible").count(), 1);
    assert.equal(
        await coast.locator(".nav-delete").evaluate((el) => getComputedStyle(el).opacity),
        "1",
    );
    await page.keyboard.press("Tab");
    assert.equal(await coast.locator(".new:focus-visible").count(), 1);
    const pane = page.locator(".preview-pane");
    assert.equal(await pane.getAttribute("tabindex"), null);
    await toggleSplitView(page);
    await page.waitForSelector("#preview-panes.split");
    assert.deepEqual(await pane.evaluateAll((nodes) => nodes.map((n) => n.tabIndex)), [0, 0]);
    await toggleSplitView(page);
    await page.waitForSelector("#preview-panes:not(.split)");
    assert.equal(await pane.getAttribute("tabindex"), null);
    await page.evaluate(() => {
        window.editorSentinel = document.querySelector("#cm .cm-content");
    });
    const editor = page.locator("#cm .cm-content");
    await editor.press("Control+End");
    await page.keyboard.insertText("Local observations");
    await row("Log").locator("a").focus();
    await page.keyboard.press("F2");
    const rename = page.locator(".nav-rename-form");
    await rename.locator('[name="title"]').fill("Voyage log");
    await rename.locator('[name="name"]').fill("voyage.md");
    await page.locator(".nav-rename-save").click();
    await row("Voyage log").waitFor();
    assert(existsSync(join(dir, "voyage.md")));
    assert((await editor.innerText()).includes("Local observations"));

    await row("Coast").hover();
    await row("Coast").locator(".nav-delete").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("checkbox", { name: "Soundings", exact: true }).waitFor();
    assert.equal(await dialog.locator("input:checked").count(), 0);
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: "Confirm deletion" });
    assert.equal(await confirmation.locator('[data-summary="references"] strong').innerText(), "1");
    assert.equal(await confirmation.locator('[data-summary="files"] strong').innerText(), "0");
    await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
    await row("Soundings").waitFor();
    assert(existsSync(join(dir, "coast.md")));
    const firstChild = () =>
        parse(readFileSync(join(dir, "dooc.yaml"), "utf8")).document.children[0].document.url;
    // The Soundings row exists before the deletion too; wait for the manifest itself.
    for (let attempt = 0; attempt < 50 && firstChild() !== "soundings.md"; attempt++)
        await page.waitForTimeout(100);
    assert.equal(firstChild(), "soundings.md");
    assert(
        await page.evaluate(
            () => window.editorSentinel === document.querySelector("#cm .cm-content"),
        ),
    );
    const separator = page.locator("#sidebar-resize");
    const box = await separator.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 45, box.y + 82, { steps: 5 });
    const id = await page.evaluate(
        () => JSON.parse(document.querySelector("#boot").textContent).docId,
    );
    const mcp = await start("editor", "node", dir, ["--only", "mcp"]);
    const response = await fetch(new URL("/mcp", mcp), {
        method: "POST",
        headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: {
                name: "write_doc",
                arguments: { id, content: "# Expedition journal\n\nMCP observations\n" },
            },
        }),
    });
    assert.equal(response.status, 200);
    const rpc = await response.json();
    assert(!rpc.error && !rpc.result.isError, JSON.stringify(rpc));
    await page.waitForTimeout(550);
    assert(await page.locator("body").evaluate((body) => body.classList.contains("resizing")));
    assert.equal(await dialog.count(), 0);
    await page.mouse.up();
    await page.waitForSelector("body:not(.resizing)");
    assert.equal(await separator.evaluate((el) => el === document.activeElement), false);
    await page.waitForFunction(() =>
        document.body.textContent.includes("Changed externally. Save to review the differences."),
    );
    assert.equal(await dialog.count(), 0);
    assert((await editor.innerText()).includes("Local observations"));
    await page.locator("#save").click();
    await dialog.getByRole("button", { name: "Use my edits" }).click();
    await page.waitForFunction(() => document.getElementById("save").dataset.state === "saved");
    assert(readFileSync(join(dir, "home.md"), "utf8").includes("Local observations"));
    const right = await page.locator("#resize").boundingBox();
    await page.mouse.move(right.x + right.width / 2, right.y + 90);
    await page.mouse.down();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("body.resizing").count(), 0);
    await page.mouse.up();
    await page.locator("#nav-manifest a").click();
    const settings = page.locator("#manifest-manager");
    const color = settings.getByLabel("Choose accent color");
    await color.fill("#19746b");
    await settings.locator('details[data-path="document.icon"] > summary').click();
    await settings
        .locator('[name="document.icon.light"]')
        .locator("..")
        .locator("..")
        .getByRole("button")
        .click();
    await dialog.getByRole("button", { name: "anchor.svg" }).click();
    await page.locator("#save").click();
    await page.waitForFunction(
        () =>
            getComputedStyle(document.documentElement)
                .getPropertyValue("--project-accent")
                .trim() === "#19746b",
    );
    const saved = parse(readFileSync(join(dir, "dooc.yaml"), "utf8"));
    assert.equal(saved.system.accent_color, "#19746b");
    assert.equal(saved.document.icon.light, "anchor.svg");
    const sourceColor = page.locator("#panel .cm-accent-picker");
    assert.equal(await sourceColor.inputValue(), "#19746b");
    await sourceColor.fill("#2d7180");
    await page.locator("#save").click();
    await page.waitForFunction(
        () =>
            document.documentElement.style.getPropertyValue("--project-accent").trim() ===
            "#2d7180",
    );
    assert.equal(
        parse(readFileSync(join(dir, "dooc.yaml"), "utf8")).system.accent_color,
        "#2d7180",
    );
    assert(
        await page.evaluate(
            () => window.editorSentinel === document.querySelector("#cm .cm-content"),
        ),
    );
    await page.evaluate(() => {
        window.fullEditorAction = window.__docsDocAction;
        delete window.__docsDocAction;
    });
    await row("Voyage log").locator("a").focus();
    await page.keyboard.press("F2");
    await dialog.getByRole("textbox", { name: "title" }).fill("Ship log");
    await dialog.getByRole("button", { name: "Save" }).click();
    await row("Ship log").waitFor();
    await page.evaluate(() => {
        window.__docsDocAction = window.fullEditorAction;
    });
    await row("Soundings").locator("a").click();
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content")?.textContent.includes("Soundings"),
    );
    await row("Soundings").locator(".nav-delete").click();
    await dialog
        .getByRole("group", { name: "Soundings", exact: true })
        .getByRole("button", { name: "Delete source files" })
        .click();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
    await row("Soundings").waitFor({ state: "detached" });
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content")?.textContent.includes("Local observations"),
    );
    assert.equal(existsSync(join(dir, "soundings.md")), false);
    assert(
        await page.evaluate(
            () => window.editorSentinel === document.querySelector("#cm .cm-content"),
        ),
    );
}

export async function testSubformatDrafts(page, root, start, open) {
    const dir = project(
        root,
        "record-drafts",
        {
            document: {
                title: "Field notes",
                url: "home.md",
                children: [
                    { document: { subformat: "issue", title: "Issues" } },
                    { document: { subformat: "note", title: "Notes" } },
                ],
            },
            json_subformats: ["issue", "note"].map((ext) => ({
                ext,
                format: "json",
                schema: "record.schema.json",
            })),
        },
        {
            "home.md": "# Expedition journal\n",
            "record.schema.json": '{"type":"object","properties":{"title":{"type":"string"}}}',
        },
    );
    const url = await start("editor", "node", dir);
    await noAutoSave(page);
    await open(page, url);
    // Joined reading can already hold the neighbouring boards; the selected one is outside them.
    const board = (ext) => page.locator(`[data-subformat-page="${ext}"]:not(.reading-neighbors *)`);
    const select = async (ext, name) => {
        await page.locator("#nav-docs .nav-row a", { hasText: name }).click();
        await board(ext).waitFor();
    };
    const form = page.locator("form#file-editor");
    const file = page.locator('#editor-header-context [name="file"]');
    const data = page.locator('form#file-editor [name="content"]');
    await select("issue", "Issues");
    await board("issue").locator("[data-subformat-create]").click();
    await file.fill("weather.issue");
    const write = async (value) => {
        const source = form.locator(".cm-content");
        await page.locator("#editor-header-context [data-record-mode]").waitFor();
        if (!(await source.isVisible()))
            await page.locator("#editor-header-context [data-record-mode]").click();
        await source.press("Control+a");
        await page.keyboard.insertText(value);
    };
    await write('{"title": "Storm watch"');
    await select("note", "Notes");
    assert.equal(await form.count(), 0);
    await board("note").locator("[data-subformat-create]").click();
    await file.fill("tide.note");
    await write('{"title":"High tide"}');
    await select("issue", "Issues");
    assert.equal(await file.inputValue(), "weather.issue");
    assert.equal(await data.inputValue(), '{"title": "Storm watch"');
    await page.reload();
    await board("issue").waitFor();
    assert.equal(await file.inputValue(), "weather.issue");
    assert.equal(await data.inputValue(), '{"title": "Storm watch"');
    await form.getByRole("button", { name: "Cancel" }).click();
    await select("note", "Notes");
    assert.equal(await file.inputValue(), "tide.note");
    await form.getByRole("button", { name: "Create", exact: true }).click();
    await page.locator("#file-editor:not(form)").waitFor();
    assert.equal(readFileSync(join(dir, "tide.note"), "utf8"), '{"title":"High tide"}');
    const field = page.locator("#file-editor [data-record-path]").filter({ visible: true }).first();
    await field.fill("Draft high tide");
    await select("issue", "Issues");
    await select("note", "Notes");
    await board("note")
        .locator("[data-record-file]")
        .first()
        .locator(".subformat-card-open")
        .click();
    assert.equal(await field.inputValue(), "Draft high tide");
    assert.equal(readFileSync(join(dir, "tide.note"), "utf8"), '{"title":"High tide"}');
    await page.locator("#save").click();
    await page.waitForFunction(() => document.getElementById("save").dataset.state === "saved");
    await select("issue", "Issues");
    assert.equal(await form.count(), 0);
    await select("note", "Notes");
    assert.equal(await form.count(), 0);
}

export async function testRemovalFileTree(page, root, start, open) {
    const first = "guides/field/spring/notes.md";
    const second = "guides/field/winter/notes.md";
    const index = "guides/field/index.md";
    const map = "maps/routes.svg";
    const unrelated = "guides/field/spring/private.txt";
    const dir = project(
        root,
        "removal-tree",
        {
            document: {
                title: "Field journal",
                url: "home.md",
                children: [
                    {
                        document: {
                            title: "Field guide",
                            url: index,
                            children: [
                                { document: { title: "Spring notes", url: first } },
                                {
                                    document: {
                                        title: "Archive",
                                        children: [
                                            { document: { title: "Winter notes", url: second } },
                                        ],
                                    },
                                },
                                { document: { title: "Route map", url: map } },
                            ],
                        },
                    },
                ],
            },
        },
        {
            "home.md": "# Field journal",
            [index]: "# Field guide",
            [first]: "# Spring",
            [second]: "# Winter",
            [map]: '<svg viewBox="0 0 16 16"/>',
            [unrelated]: "Notebook",
        },
    );
    const git = (...args) => execFileSync("git", ["-C", dir, ...args], { stdio: "pipe" });
    git("init", "-b", "main");
    git("add", "--", "dooc.yaml", "home.md", index, first, second);
    git(
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-m",
        "Initial guide",
    );
    writeFileSync(join(dir, first), "# Updated spring observations\n");
    await open(page, await start("editor", "node", dir));
    const row = page
        .locator("#nav-docs .nav-row")
        .filter({ has: page.getByRole("link", { name: "Field guide", exact: true }) });
    const dialog = page.getByRole("dialog");
    const check = (name) => dialog.getByRole("checkbox", { name, exact: true });
    const mode = (group, name) =>
        dialog
            .getByRole("group", { name: group, exact: true })
            .getByRole("button", { name, exact: true });
    const review = async () => {
        await row.hover();
        await row.locator(".nav-delete").click();
        await check("Select all").waitFor();
    };
    await page.evaluate(() => {
        window.removalEditor = document.querySelector("#cm .cm-content");
    });
    await review();
    assert.equal(await dialog.locator("h2").innerText(), "Delete");
    const columns = await dialog
        .locator(".removal-modes")
        .evaluateAll((groups) => groups.map((group) => group.getBoundingClientRect().right));
    assert(Math.max(...columns) - Math.min(...columns) < 1);
    assert.equal(
        await mode("All pages", "Remove sidebar reference").evaluate(
            (button) => getComputedStyle(button).boxShadow,
        ),
        "none",
    );
    assert.equal(await check("Spring notes").isChecked(), false);
    assert.equal(await check(unrelated).count(), 0);
    await check("Select all").check();
    assert(await check("Field guide").isChecked());
    assert(await check("Winter notes").isChecked());
    await check("Winter notes").uncheck();
    assert(await check("Archive").evaluate((box) => box.indeterminate));
    assert(await check("Select all").evaluate((box) => box.indeterminate));
    await mode("All pages", "Delete source files").click();
    const remove = dialog.getByRole("button", { name: "Delete", exact: true });
    await remove.click();
    const confirmation = page.getByRole("dialog", { name: "Confirm deletion" });
    const count = (key) => confirmation.locator(`[data-summary="${key}"] strong`).innerText();
    assert.equal(await count("files"), "3");
    assert.equal(await count("uncommittedChanges"), "1");
    assert.equal(await count("references"), "1");
    await confirmation.getByRole("button", { name: "Back" }).click();
    assert(await check("Select all").evaluate((box) => box.indeterminate));
    await mode("All pages", "Remove sidebar reference").click();
    await check("Field guide").check();
    await check("Field guide").uncheck();
    assert(await remove.isDisabled());
    await dialog.getByRole("button", { name: "Cancel" }).click();
    for (const file of [index, first, second, map, unrelated]) assert(existsSync(join(dir, file)));
    await review();
    await check("Select all").check();
    await check("Winter notes").uncheck();
    await mode("Spring notes", "Delete source files").click();
    await mode("Route map", "Delete source files").click();
    await remove.click();
    assert.equal(await count("files"), "2");
    assert.equal(await count("uncommittedChanges"), "1");
    assert.equal(await count("references"), "2");
    const fileGroup = confirmation.getByRole("region", { name: "File deletions" });
    await fileGroup.locator('[data-summary="uncommittedChanges"] summary').click();
    assert.equal(
        await fileGroup.locator('[data-summary="uncommittedChanges"] li:visible').innerText(),
        first,
    );
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    for (const file of [first, map]) assert(existsSync(join(dir, file)));
    await review();
    await page.evaluate(() => {
        const connection = window.__doocConnections.items.get(window.__doocConnections.active);
        const fetch = connection.fetch;
        connection.fetch = (url, init) => {
            if (url === "/api/delete" && init?.body) {
                connection.fetch = fetch;
                const { id, preview } = JSON.parse(init.body);
                if (!preview) throw Error("The review must be a preview on older servers");
                return fetch(url, { ...init, body: JSON.stringify({ id, preview }) });
            }
            return fetch(url, init);
        };
    });
    await remove.click();
    await dialog.getByText("Update the workspace server to review this deletion.").waitFor();
    await dialog.getByRole("button", { name: "OK" }).click();
    assert(existsSync(join(dir, index)));
    assert((await row.count()) === 1);
    await review();
    await check("Select all").check();
    await check("Winter notes").uncheck();
    await mode("Spring notes", "Delete source files").click();
    await mode("Route map", "Delete source files").click();
    await remove.click();
    await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
    await row.waitFor({ state: "detached" });
    for (const file of [first, map]) assert.equal(existsSync(join(dir, file)), false);
    for (const file of [index, second, unrelated, "home.md"]) assert(existsSync(join(dir, file)));
    assert(
        await page.evaluate(
            () => window.removalEditor === document.querySelector("#cm .cm-content"),
        ),
    );
}
