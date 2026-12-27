import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writePsdUint8Array } from "ag-psd";
import { strToU8, zipSync } from "fflate";
import { PREVIEWERS } from "../../packages/engine/src/core/previewers.ts";
import { openResourceTab } from "./interactive-preview.mjs";

const sample = (path) => new Uint8Array(readFileSync(join("dooc-docs/contents/catalog", path)));

function viewerFixtures() {
    const source = (type, file) => readFileSync(join("dooc-docs/contents", type, file), "utf8");
    return {
        "dooc-model-viewer": ["triangle.obj", "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n", "canvas"],
        markdown: ["sample.md", "# Heading\n\n![Missing](file.png)", "h1"],
        table: ["data.csv", "a,b\n1,2", "table td"],
        image: [
            "a.svg",
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><circle r="1"/></svg>',
            "iframe[sandbox='']",
        ],
        html: [
            "widget.html",
            "<!--fig\ntitle: Widget\n-->\n<h2>Frame</h2>",
            "iframe[sandbox='allow-scripts']",
        ],
        code: ["example.ts", "const result = 5;", ".codeblk pre"],
        video: ["clip.webm", "", "video[controls]"],
        audio: ["sweep.wav", sample("audio/sweep.wav"), ".video-controls .video-seek"],
        font: ["dm-sans.woff2", sample("font/dm-sans.woff2"), 'textarea[aria-label="Sample text"]'],
        lottie: ["orbit.lottie", sample("lottie/orbit.lottie"), "canvas"],
        map: ["harbor.geojson", source("catalog/map", "harbor.geojson"), "canvas"],
        calendar: [
            "launch.ics",
            source("catalog/calendar", "launch.ics"),
            'button[aria-label="Next month"]',
        ],
        psd: ["landscape.psd", sample("psd/landscape.psd"), "canvas"],
        pdf: ["report.pdf", "%PDF-1.4", "object[type='application/pdf']"],
        dxf: ["plate.dxf", source("dxf", "mounting-plate.dxf"), "iframe[sandbox='']"],
        schemath: ["demo.schemath", source("schemath", "document.schemath"), "svg"],
        graphth: ["demo.graphth", source("graphth", "workflow.graphth"), "svg"],
        termth: ["demo.termth", source("termth", "workspace.termth"), ".terms"],
        callouth: ["demo.callouth", source("callouth", "publish.callouth"), ".callout"],
        mermaid: ["demo.mermaid", "flowchart LR\nA-->B", "svg"],
        record: ["example.note", '{"title":"Demo"}', "dd"],
    };
}

// Change the file bytes while keeping each binary format decodable after the hot reload.
function revisedFixture(id, contents) {
    if (typeof contents === "string") return `${contents}\n`;
    if (id === "lottie")
        return zipSync({
            "manifest.json": strToU8('{"version":"2","animations":[{"id":"single"}]}'),
            "a/single.json": sample("lottie/orbit.json"),
        });
    if (id === "psd")
        return writePsdUint8Array({
            width: 1,
            height: 1,
            imageData: { width: 1, height: 1, data: new Uint8ClampedArray([50, 60, 70, 255]) },
        });
    const next = contents.slice();
    if (id === "font")
        next[27] ^= 1; // WOFF2 minor version.
    else if (id === "audio")
        next[next.length - 1] ^= 1; // Final PCM sample.
    else throw new Error(`Missing binary test update for ${id}`);
    return next;
}

async function exerciseCatalogViewer(id, viewer) {
    const button = (name) => viewer.getByRole("button", { name, exact: true });
    if (id === "audio") {
        await viewer.getByLabel("Waveform position").waitFor();
        await button("Loop").click();
        assert.equal(await button("Loop").getAttribute("aria-pressed"), "true");
    } else if (id === "font") {
        const specimen = viewer.getByLabel("Sample text");
        const original = await specimen.inputValue();
        await specimen.fill("New specimen");
        await button("Reset").click();
        assert.equal(await specimen.inputValue(), original);
    } else if (id === "lottie") {
        await button("Next frame").click();
        assert.equal(await viewer.getByLabel("Frame", { exact: true }).inputValue(), "1");
        await viewer.getByLabel("Animation", { exact: true }).selectOption("Retrograde");
        assert.equal(await viewer.getByLabel("Frame", { exact: true }).inputValue(), "0");
    } else if (id === "map") {
        await viewer.getByLabel("Feature").selectOption("Harbor reserve");
        await viewer.locator("summary").click();
        await viewer.getByText("Research vessels", { exact: true }).waitFor();
    } else if (id === "calendar") {
        await viewer.getByText("March 2027", { exact: true }).waitFor();
        await button("Next month").click();
        await viewer.getByText("April 2027", { exact: true }).waitFor();
    } else if (id === "psd") {
        await button("Sun and stars").click();
        assert.equal(await viewer.locator("canvas").getAttribute("aria-label"), "Sun and stars");
        await button("Composite").click();
        assert.equal(await viewer.locator("canvas").getAttribute("aria-label"), "Composite");
    }
}

export async function testFileViewers(page, root, start, open, buildBundle) {
    const project = join(root, "file-viewers");
    mkdirSync(project);
    const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO6faQAAAABJRU5ErkJggg==",
        "base64",
    );
    writeFileSync(join(project, "floor.png"), png);
    writeFileSync(join(project, "source.note"), "raw\r\nbytes\r\n");
    writeFileSync(join(project, "binary.note"), Buffer.from([0, 255, 13, 10]));
    writeFileSync(join(project, "rows.csv"), "name,value\nfirst,7\n");
    const item = '{"title":"Current record","value":7}\n';
    writeFileSync(join(project, "task.item"), item);
    writeFileSync(
        join(project, "item.schema.json"),
        JSON.stringify({
            $schema: "https://json-schema.org/draft/2020-12/schema",
            type: "object",
            properties: { title: { type: "string" }, value: { type: "integer" } },
        }),
    );
    writeFileSync(
        join(project, "nested.md"),
        "# Nested page\n\n![Nested image](floor.png)\n\n![Repeat](nested.md)\n",
    );
    writeFileSync(
        join(project, "home.md"),
        "# Viewer fixtures\n\n![Floor plan](floor.png)\n\n![Note](source.note)\n\n![](rows.csv#H)\n\n| Count |\n| --- |\n| 3 |\n\n![](task.item)\n\n![](binary.note)\n\n![](nested.md)\n",
    );
    writeFileSync(
        join(project, "dooc.yaml"),
        "document:\n  title: Viewer fixtures\n  url: home.md\njson_subformats:\n  - ext: item\n    format: json\n    schema: item.schema.json\n",
    );
    const url = await start("editor", "node", project);
    let allow;
    const hold = new Promise((resolve) => {
        allow = resolve;
    });
    await page.route("**/assets/viewers/*.js", async (route) => {
        await hold;
        await route.continue();
    });
    await open(page, url);
    const preview = page.locator("main dooc-file-view[data-file='floor.png']").first();
    await preview.locator("img").waitFor();
    const before = await preview.locator("img").boundingBox();
    allow();
    await preview.locator("dooc-viewer-image img").waitFor();
    assert.deepEqual(await preview.locator("img").boundingBox(), before);
    assert.deepEqual(
        await preview
            .locator("dooc-viewer-image")
            .evaluate(async (v) => [...new Uint8Array(await v.file.arrayBuffer())]),
        [...png],
    );
    await page.locator("dooc-viewer-table-header th").filter({ hasText: "name" }).first().waitFor();
    await page.getByRole("link", { name: "Repeat", exact: true }).waitFor();
    await page.unroute("**/assets/viewers/*.js");
    const tableTab = await openResourceTab(
        page,
        page.locator('dooc-file-view[data-file="rows.csv"]').locator(".."),
    );
    await tableTab.locator("dooc-viewer-table-header th").filter({ hasText: "name" }).waitFor();
    writeFileSync(join(project, "rows.csv"), "name,value\nupdated,8\n");
    await tableTab.locator("dooc-viewer-table-header td").filter({ hasText: "updated" }).waitFor();
    await tableTab.close();
    const nestedTab = await openResourceTab(
        page,
        page
            .locator('dooc-file-view[data-file="nested.md"][data-viewer-file]')
            .first()
            .locator(".."),
    );
    await nestedTab.locator("dooc-viewer-markdown h1").waitFor();
    await nestedTab.locator("dooc-viewer-image img").waitFor();
    assert.equal(await nestedTab.locator("dooc-viewer-markdown").count(), 1);
    await nestedTab.close();
    const standalone = await page.context().newPage();
    await standalone.route("**/blank", (route) =>
        route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }),
    );
    await standalone.goto(new URL("blank", url).href);
    const cases = Object.entries(viewerFixtures());
    cases.push([
        "dooc-model-viewer",
        ["gantry.blend", sample("model/gantry.blend"), "output:empty"],
    ]);
    for (const [name, [filename, source, selector]] of cases) {
        await standalone.evaluate(
            async ({ name, filename, source, base }) => {
                const cls = (await import(new URL(`assets/viewers/${name}.js`, base).href)).default;
                const tag = `fixture-${name}`;
                if (!customElements.get(tag)) customElements.define(tag, cls);
                const viewer = document.createElement(tag);
                viewer.file = new File([source], filename);
                document.body.replaceChildren(viewer);
            },
            { name, filename, source, base: url },
        );
        const viewer = standalone.locator(`fixture-${name}`);
        await viewer.locator(selector).first().waitFor({ state: "attached" });
        await exerciseCatalogViewer(name, viewer);
    }
    await standalone.close();
    const ctx = page.context();
    const detail = await ctx.newPage();
    const library = await ctx.newPage();
    await Promise.all([
        detail.goto(new URL("_files/file/floor.png", url).href),
        library.goto(new URL("_format/png", url).href),
    ]);
    const otherPreviews = [
        detail.locator(".res-file-page dooc-file-view[data-file='floor.png']"),
        library.locator(".format-card dooc-file-view[data-file='floor.png']"),
    ];
    await Promise.all(otherPreviews.map((slot) => slot.locator("img").first().waitFor()));
    const manager = await ctx.newPage();
    await open(manager, url);
    await manager.locator("#nav-extensions a").click();
    const panel = manager.getByRole("region", { name: "File viewers" });
    await panel.waitFor();
    assert.deepEqual(
        (
            await panel
                .locator("[data-viewer-name]")
                .evaluateAll((rows) => rows.map((row) => row.dataset.viewerName))
        ).sort(),
        PREVIEWERS.map(({ id }) => id).sort(),
    );
    const apply = async (ext, viewer) => {
        await panel.getByRole("textbox", { name: "File extension" }).fill(ext);
        await panel
            .getByRole("combobox", { name: "File viewer", exact: true })
            .selectOption(viewer);
        await panel.getByRole("button", { name: "Apply", exact: true }).click();
    };
    const built = join(root, "built-file-viewer");
    mkdirSync(built);
    const pack = (version, text) => {
        writeFileSync(
            join(built, "package.json"),
            JSON.stringify({
                name: "test-preview",
                version,
                type: "module",
                main: "viewer.js",
                dooc: { fileViewer: true },
            }),
        );
        writeFileSync(join(built, "viewer.js"), text);
        const archive = join(root, `test-preview-${version}.zip`);
        execFileSync(process.execPath, ["dist/server/cli.js", "plugin", "pack", built, archive], {
            stdio: "pipe",
        });
        return readFileSync(archive);
    };
    const module = (label) => `export default class extends HTMLElement {
        async connectedCallback() {
            if (!(this.file instanceof File) || Object.keys(this).join() !== "file") throw new Error("Expected one File");
            this.textContent=${JSON.stringify(label)} + this.file.name + ":" + (await this.file.arrayBuffer()).byteLength;
        }
    }`;
    const release = pack("1.0.0", module("first "));
    const install = async (bytes) => {
        await manager.locator('input[type=file][accept=".zip,application/zip"]').setInputFiles({
            name: "test-preview.zip",
            mimeType: "application/zip",
            buffer: bytes,
        });
        await manager
            .getByRole("dialog")
            .getByRole("button", { name: "Install", exact: true })
            .click();
    };
    await apply("png", "");
    await preview.getByRole("link", { name: "Floor plan" }).waitFor();
    await install(release);
    await panel.locator('[data-viewer-name="test-preview"]').waitFor();
    await apply("png", "test-preview");
    await preview.getByText(`first floor.png:${png.length}`, { exact: true }).waitFor();
    for (const slot of otherPreviews) {
        await slot.getByText(`first floor.png:${png.length}`, { exact: true }).waitFor();
        assert.deepEqual(
            await slot
                .locator(":scope > *")
                .evaluate(async (el) => [...new Uint8Array(await el.file.arrayBuffer())]),
            [...png],
        );
    }
    await apply("note", "test-preview");
    await page.locator("main").getByText("first source.note:12", { exact: true }).waitFor();
    const binary = page.locator("dooc-file-view[data-file='binary.note']");
    await binary.getByText("first binary.note:4", { exact: true }).waitFor();
    const customTab = await openResourceTab(page, binary.locator(".."));
    await customTab.getByText("first binary.note:4", { exact: true }).waitFor();
    assert.deepEqual(
        await binary
            .locator(":scope > *")
            .evaluate(async (el) => [...new Uint8Array(await el.file.arrayBuffer())]),
        [0, 255, 13, 10],
    );
    writeFileSync(join(project, "binary.note"), Buffer.from([0, 237, 255]));
    await customTab.getByText("first binary.note:3", { exact: true }).waitFor();
    assert.deepEqual(
        await customTab.locator("dooc-file-view > *").evaluate(async (viewer) => {
            if (!(viewer.file instanceof File)) throw new Error("Expected a File from this tab");
            return [...new Uint8Array(await viewer.file.arrayBuffer())];
        }),
        [0, 237, 255],
    );
    const board = page.locator('[data-subformat-embed="item"]');
    await board.getByRole("button", { name: "Search records" }).click();
    const filter = board.getByRole("searchbox");
    await filter.fill("Current record");
    await apply("item", "test-preview");
    await page
        .locator(".subformat-card")
        .getByText(`first task.item:${item.length}`, { exact: true })
        .waitFor();
    assert.equal(await filter.inputValue(), "Current record");
    const recordTab = await openResourceTab(
        page,
        page.locator('.subformat-card[data-record-file="task.item"]'),
    );
    await recordTab.getByText(`first task.item:${item.length}`, { exact: true }).waitFor();
    await recordTab.close();
    await page.locator("#opt-autosave").evaluate((input) => {
        input.checked = false;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.locator("#cm .cm-content").focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\n\nUnsaved viewer draft.");
    await page.locator("main p").filter({ hasText: "Unsaved viewer draft." }).first().waitFor();
    await apply("md", "test-preview");
    const draft = page.locator('main dooc-file-view[data-page-view][data-file="home.md"]').first();
    await draft.getByText(/^first home\.md:/).waitFor();
    assert.match(
        await draft.locator(":scope > *").evaluate((el) => el.file.text()),
        /Unsaved viewer draft\./,
    );
    await apply("md", "markdown");
    await page.locator("main p").filter({ hasText: "Unsaved viewer draft." }).first().waitFor();
    assert(!readFileSync(join(project, "home.md"), "utf8").includes("Unsaved viewer draft."));

    const catalog = "https://catalog.invalid/viewers.json";
    const archive = "https://catalog.invalid/test.zip";
    const upgrade = pack("2.0.0", module("second "));
    let digest = "f".repeat(64);
    await manager.route(catalog, (route) =>
        route.fulfill({
            json: [{ name: "test-preview", version: "2.0.0", url: archive, sha256: digest }],
        }),
    );
    await manager.route(archive, (route) =>
        route.fulfill({ contentType: "application/zip", body: upgrade }),
    );
    await panel.getByText("Marketplace", { exact: true }).click();
    await panel.getByRole("textbox", { name: "Marketplace catalog URL" }).fill(catalog);
    const fromCatalog = async () => {
        await panel.getByRole("button", { name: "Load catalog" }).click();
        await panel.getByRole("button", { name: "Install", exact: true }).click();
        await manager
            .getByRole("dialog")
            .getByRole("button", { name: "Install", exact: true })
            .click();
    };
    await fromCatalog();
    await panel.getByRole("status").filter({ hasText: "digest mismatch" }).waitFor();
    assert.match(await preview.innerText(), /first floor/);
    digest = createHash("sha256").update(upgrade).digest("hex");
    await fromCatalog();
    await preview.getByText(`second floor.png:${png.length}`, { exact: true }).waitFor();
    await customTab.getByText("second binary.note:3", { exact: true }).waitFor();
    await customTab.close();
    await install(pack("3.0.0", "throw new Error('Invalid viewer revision')"));
    await manager
        .getByText(/Invalid viewer revision/)
        .first()
        .waitFor();
    assert.match(await preview.innerText(), /second floor/);
    await detail.route("https://catalog.invalid/**", (route) => route.abort());
    await detail.reload();
    await otherPreviews[0].getByText(`second floor.png:${png.length}`, { exact: true }).waitFor();
    await panel
        .locator('[data-viewer-name="test-preview"]')
        .getByRole("button", { name: "Disable" })
        .click();
    await preview.getByRole("link", { name: "Floor plan" }).waitFor();
    await apply("png", "image");
    await preview.locator("dooc-viewer-image img").waitFor();
    const catalogUrl = new URL("assets/viewers/catalog.json", url).href;
    const bundled = await (await manager.request.get(catalogUrl)).json();
    const table = bundled.find(({ name }) => name === "table");
    assert.equal(bundled.length, PREVIEWERS.length);
    if (!(await panel.getByRole("button", { name: "Load catalog" }).isVisible()))
        await panel.getByText("Marketplace", { exact: true }).click();
    await panel.getByRole("textbox", { name: "Marketplace catalog URL" }).fill(catalogUrl);
    await panel.getByRole("button", { name: "Load catalog" }).click();
    const zipLink = panel.locator('a[download="table.zip"]');
    assert.equal(await zipLink.getAttribute("href"), new URL(table.url, catalogUrl).href);
    const [download] = await Promise.all([manager.waitForEvent("download"), zipLink.click()]);
    assert.equal(
        createHash("sha256")
            .update(readFileSync(await download.path()))
            .digest("hex"),
        table.sha256,
    );
    const installBundled = async (name) => {
        await panel
            .locator(`a[download="${name}.zip"]`)
            .locator("..")
            .getByRole("button", { name: "Install", exact: true })
            .click();
        await manager
            .getByRole("dialog")
            .getByRole("button", { name: "Install", exact: true })
            .click();
    };
    const restoreBundled = async (name) => {
        await panel
            .locator(`[data-viewer-name="${name}"]`)
            .getByRole("button", { name: "Restore bundled viewer" })
            .click();
        await manager
            .getByRole("dialog")
            .getByRole("button", { name: "Remove", exact: true })
            .click();
    };
    await installBundled("table");
    const installedTable = page.locator(`dooc-viewer-${table.sha256}-header`);
    await installedTable.getByRole("columnheader", { name: "name", exact: true }).waitFor();
    await restoreBundled("table");
    await page.locator("dooc-viewer-table-header th").first().waitFor();
    const originalArticle = await draft.locator(":scope > * > article").elementHandle();
    await installBundled("markdown");
    const markdown = bundled.find(({ name }) => name === "markdown");
    const installedArticle = draft.locator(`:scope > dooc-viewer-${markdown.sha256} > article`);
    assert(await installedArticle.evaluate((el, original) => el === original, originalArticle));
    await installedArticle.getByText("Unsaved viewer draft.", { exact: true }).waitFor();
    await restoreBundled("markdown");
    await draft.locator(":scope > dooc-viewer-markdown > article").waitFor();
    await Promise.all([detail.close(), library.close()]);
    await manager.close();

    const minimum = await start("reader", "node", project, ["--viewers", "minimum"]);
    const requested = [];
    page.on("request", (request) => requested.push(request.url()));
    await open(page, minimum, false);
    const minimumCatalog = await (
        await page.request.get(new URL("assets/viewers/catalog.json", minimum).href)
    ).json();
    assert.deepEqual(
        minimumCatalog.map(({ name }) => name),
        ["markdown"],
    );
    await page.locator("main h1#viewer-fixtures").waitFor();
    await page.locator("dooc-viewer-markdown").first().waitFor({ state: "attached" });
    await preview.getByRole("link", { name: "Floor plan" }).waitFor();
    assert.equal(await preview.locator("img").count(), 0);
    assert(!requested.some((url) => url.includes("/assets/viewers/image.js")));
    for (const viewers of ["standard", "minimum"]) {
        const built = await buildBundle(project, { format: "html", viewers });
        const context = await page
            .context()
            .browser()
            .newContext({ javaScriptEnabled: false, offline: true });
        const offline = await context.newPage();
        await offline.setContent(String(built.data));
        assert.equal(
            await offline.locator("main img[alt='Floor plan']").count(),
            viewers === "standard" ? 1 : 0,
        );
        if (viewers === "minimum")
            await offline.locator("main").getByText("Floor plan", { exact: true }).waitFor();
        const split = await buildBundle(project, { format: "html", viewers, split: true });
        await offline.route("http://publication.test/**", (route) => {
            const path = new URL(route.request().url()).pathname.slice(1);
            const data = path ? split.files.get(path) : split.data;
            return data === undefined
                ? route.abort()
                : route.fulfill({
                      body: data,
                      contentType:
                          !path || path.endsWith(".html")
                              ? "text/html"
                              : path.endsWith(".png")
                                ? "image/png"
                                : "application/octet-stream",
                  });
        });
        await offline.goto("http://publication.test/");
        const frame = offline.frameLocator("main iframe").first();
        await frame.locator("h1#viewer-fixtures").waitFor();
        if (viewers === "standard")
            await frame.getByRole("img", { name: "Floor plan", exact: true }).waitFor();
        else await frame.getByText("Floor plan", { exact: true }).waitFor();
        await context.close();
    }
}

export async function testViewerTabs(page, root, start, open) {
    const project = join(root, "viewer-tabs");
    mkdirSync(project);
    const fixtures = viewerFixtures();
    const embeds = [];
    for (const { id } of PREVIEWERS) {
        const [filename, contents] = fixtures[id];
        writeFileSync(join(project, filename), contents);
        embeds.push(`![](${filename})`);
    }
    writeFileSync(join(project, "home.md"), embeds.join("\n\n"));
    writeFileSync(
        join(project, "note.schema.json"),
        JSON.stringify({
            $schema: "https://json-schema.org/draft/2020-12/schema",
            type: "object",
            properties: { title: { type: "string" } },
        }),
    );
    writeFileSync(
        join(project, "dooc.yaml"),
        "document: {title: Viewer tabs, url: home.md}\njson_subformats:\n  - ext: note\n    format: json\n    schema: note.schema.json\n",
    );
    await open(page, await start("reader", "node", project), false);
    for (const { id } of PREVIEWERS) {
        const [filename, contents, selector] = fixtures[id];
        const resource = page
            .locator(
                `main :is(.downloadable-resource, .subformat-card):has([data-resource-open-tab="${filename}"])`,
            )
            .last();
        const tab = await openResourceTab(page, resource);
        const viewer = tab.locator(`article > dooc-file-view > dooc-viewer-${id}`);
        const content = viewer
            .locator(id === "video" ? ".video-controls .video-seek" : selector)
            .first();
        await content.waitFor({ state: "attached" });
        const initial = await viewer.elementHandle();
        const next = revisedFixture(id, contents);
        writeFileSync(join(project, filename), next);
        await tab.waitForFunction((node) => !node.isConnected, initial);
        await content.waitFor({ state: "attached" });
        const updated = await viewer.evaluate(
            async (node) => new Uint8Array(await node.file.arrayBuffer()),
        );
        assert.deepEqual(updated, new Uint8Array(Buffer.from(next)), filename);
        await tab.close();
    }
}
