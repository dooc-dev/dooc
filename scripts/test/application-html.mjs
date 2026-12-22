import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { parseContentSource } from "../../dist/engine/compiler/code-blocks.js";
import { blocksHtml } from "../../dist/engine/core/html.js";
import { clientContentType } from "../../dist/server/static-client.js";
import { observeNextWorkspaceWorker } from "./engine-probe.mjs";

const cli = fileURLToPath(new URL("../../dist/server/cli.js", import.meta.url));

for (const [name, run] of [
    [
        "Standalone editor and reader open from disk with all resources embedded",
        testApplicationHtml,
    ],
    [
        "Minimum viewer builds edit and reopen a project offline",
        (page, directory) => testApplicationHtml(page, directory, true),
    ],
    ["Split editor and reader work on a nested static host", testSplitApplications],
]) {
    test(name, { timeout: 120_000 }, async (t) => {
        const directory = mkdtempSync(join(tmpdir(), "dooc-application-"));
        t.after(() => rmSync(directory, { recursive: true, force: true }));
        const browser = await chromium.launch();
        t.after(() => browser.close());
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        page.setDefaultTimeout(30_000);
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await run(page, directory);
        assert.deepEqual(errors, [], "Browser scripts must not raise uncaught errors");
    });
}

export async function testApplicationHtml(page, directory, minimum = false) {
    mkdirSync(directory, { recursive: true });
    const urls = {};
    for (const product of ["editor", "reader"]) {
        const file = join(directory, `dooc-${product}.html`);
        const flags = minimum ? ["--viewers", "minimum"] : [];
        execFileSync(process.execPath, [cli, product, "build", ...flags], { cwd: directory });
        urls[product] = pathToFileURL(file).href;
    }
    assert.deepEqual(readdirSync(directory).sort(), ["dooc-editor.html", "dooc-reader.html"]);
    const requests = new Set();
    page.on("request", (request) => {
        const url = new URL(request.url());
        url.hash = "";
        if (["file:", "http:", "https:"].includes(url.protocol)) requests.add(url.href);
    });

    for (const product of ["editor", "reader"]) {
        const destination = join(directory, product);
        mkdirSync(destination);
        const file = join(destination, "移動済み.html");
        renameSync(fileURLToPath(urls[product]), file);
        urls[product] = pathToFileURL(file).href;
    }
    await editAndReadWorkspace(page, urls, { minimum });
    const hosted = "http://localhost/dooc/apps/reader.html";
    await page.route(hosted, (route) =>
        route.fulfill({ path: fileURLToPath(urls.reader), contentType: "text/html" }),
    );
    await checkReaderNavigation(page, hosted);
    assert.deepEqual([...requests].sort(), [...Object.values(urls), hosted].sort());
}

async function verifyViewerModules(page, minimum) {
    const digests = await page.evaluate(async () => {
        const hashes = {};
        for (const [path, url] of Object.entries(globalThis.__doocClientAssets)) {
            if (!path.startsWith("/assets/viewers/") || !path.endsWith(".js")) continue;
            if (!url.startsWith("blob:")) throw new Error("Expected a local viewer blob");
            const bytes = await (await fetch(url)).arrayBuffer();
            const digest = await crypto.subtle.digest("SHA-256", bytes);
            hashes[path.slice("/assets/".length)] = Array.from(new Uint8Array(digest), (b) =>
                b.toString(16).padStart(2, "0"),
            ).join("");
        }
        return hashes;
    });
    const folder = new URL("../../dist/viewers/", import.meta.url);
    const entries = minimum
        ? ["markdown.js"]
        : readdirSync(folder).filter((name) => name.endsWith(".js"));
    assert.ok(entries.length > 0);
    assert.equal(Object.keys(digests).length, entries.length);
    for (const entry of entries) {
        const expected = createHash("sha256")
            .update(readFileSync(new URL(entry, folder)))
            .digest("hex");
        assert.equal(digests[`viewers/${entry}`], expected, entry);
    }
}

// Each small standalone viewer must preserve the compiler's HTML and diagnostics.
async function verifyFileRendering(page) {
    const cases = [
        ["table", "data.csv", 'x,y\r\n1,"a,b"'],
        ["table", "data.tsv", "x\ty\n1\t東京", true],
        ["table", "data.csv", '1,"unclosed'],
        ["graphth", "sample.graphth", "[a]: One\n[b]: Two\n[a] -> [b]"],
        ["graphth", "empty.graphth", ""],
        ["schemath", "sample.schemath", "items:\n  id: pk"],
        ["termth", "sample.termth", "name: 案内\ndefinition: A guide"],
        ["termth", "empty.termth", "name: Test"],
        ["callouth", "sample.callouth", "Use **bold**\n\n- Item"],
        ["code", "example.ts", "const title = '<&>';\r\n"],
    ];
    const rendered = await page.evaluate(async (cases) => {
        const results = [];
        for (const [viewer, name, source, header] of cases) {
            const url = globalThis.__doocClientAssets[`/assets/viewers/${viewer}.js`];
            const module = await import(url);
            const Viewer = header ? module.Header : module.default;
            const tag = `dooc-test-viewer-${results.length}`;
            customElements.define(tag, class extends Viewer {});
            const element = document.createElement(tag);
            element.file = new File([source], name);
            try {
                results.push({ html: await element.renderFile() });
            } catch (error) {
                results.push({ error: error.message });
            }
        }
        return results;
    }, cases);
    for (const [index, [viewer, name, source, header]] of cases.entries()) {
        const lang = name.split(".").pop();
        const { blocks, errors } =
            viewer === "code"
                ? {
                      blocks: [
                          { type: "code", filename: name, lang, lines: source.split(/\r?\n/) },
                      ],
                      errors: [],
                  }
                : parseContentSource(lang, source, name);
        if (header) blocks[0].tableMode = "header";
        const expected = errors.length
            ? { error: errors.map((e) => e.message).join("\n") }
            : { html: blocksHtml(blocks) };
        assert.deepEqual(rendered[index], expected, name);
    }
}

async function editAndReadWorkspace(page, urls, { split = false, minimum = false } = {}) {
    const open = (action) => observeNextWorkspaceWorker(page, action);
    const verify = async (worker) => {
        const counts = await worker.evaluate(() => self.engineCounts);
        assert.equal(counts.instances, 1);
        assert.equal(counts.calls, counts.releases);
        assert.equal(counts.allocations, counts.calls);
        assert.equal(counts.errors, 0);
        assert.ok(
            counts.calls > 1 && counts.operations.markdown,
            "Expected the packaged workspace compiler",
        );
    };
    await page.goto(urls.editor);
    await page.locator("#editor-open-workspace:enabled").click();
    if (!split) {
        await verifyViewerModules(page, minimum);
        if (!minimum) await verifyFileRendering(page);
    }
    const chooser = page.locator(".workspace-dialog");
    await chooser.getByRole("tab", { name: "New" }).click();
    await chooser.getByRole("radio", { name: "Browser storage" }).check();
    const editorWorker = await open(() =>
        chooser.getByRole("button", { name: "Create project" }).click(),
    );
    const editor = page.locator("#cm .cm-content");
    await editor.fill(
        [
            "# Portable handbook",
            "",
            "Saved from the editor.",
            "",
            "~~~mermaid",
            "flowchart LR",
            "A --> B",
            "~~~",
            "",
            "~~~schemath",
            "items:",
            "  id: pk",
            "~~~",
            "",
        ].join("\n"),
    );
    await editor.press("Control+s");
    await page.waitForFunction(() => document.querySelector("#save")?.dataset.state === "saved");
    await verify(editorWorker);
    await page.evaluate(async () => {
        const connection = window.__doocConnections.items.get(window.__doocConnections.active);
        let state = await connection.client.request("git", { action: "read" });
        for (const { path } of state.changes) {
            await connection.client.request("git", {
                action: "stage",
                path,
                version: state.version,
            });
            state = await connection.client.request("git", { action: "read" });
        }
        await connection.client.request("git", {
            action: "commit",
            message: "Publish handbook",
            version: state.version,
        });
    });

    const openSaved = async () => {
        await chooser.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
        await chooser.getByRole("button", { name: "Open project" }).click();
    };
    await page.reload();
    await page.locator("#editor-open-workspace:enabled").click();
    await openSaved();
    assert.match(await editor.innerText(), /Saved from the editor/);

    await page.goto(urls.reader);
    await chooser.waitFor();
    if (!split) await verifyViewerModules(page, minimum);
    assert.ok(
        await page.evaluate(
            async () => (await document.fonts.load("14px 'UDEV Gothic'")).length > 0,
        ),
    );
    const readerWorker = await open(openSaved);
    await page.locator("body[data-dooc-reader]").waitFor();
    assert.match(await page.locator("main").innerText(), /Saved from the editor/);
    if (minimum) {
        const code = await page.locator("main pre code").allTextContents();
        assert.deepEqual(
            code.map((text) => text.trim()),
            ["flowchart LR\nA --> B", "items:\n  id: pk"],
        );
    } else {
        await page.locator('main [data-mermaid="ready"] svg').first().waitFor();
        await page.locator("main .doc-sg-flow .react-flow").first().waitFor();
    }
    await verify(readerWorker);
    assert.equal(await editor.count(), 0);
    assert.equal(new URL(page.url()).pathname, new URL(urls.reader).pathname);
}

async function checkReaderNavigation(page, hosted) {
    await page.goto("about:blank");
    await page.addInitScript(() => {
        window.showDirectoryPicker = async ({ mode }) => {
            if (mode !== "read") throw new Error("Reader requested write access");
            const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(
                "handbook",
                { create: true },
            );
            for (const [path, text] of [
                [
                    "dooc.yaml",
                    "document: {title: Handbook, url: intro.md, children: [{document: {title: Guide, url: guide.md}}]}",
                ],
                ["intro.md", "# Introduction"],
                ["guide.md", "# The second page"],
            ]) {
                const file = await directory.getFileHandle(path, { create: true });
                const writer = await file.createWritable();
                await writer.write(text);
                await writer.close();
            }
            return directory;
        };
    });
    await page.goto(`${hosted}#dooc-route=%`);
    const openFolder = () =>
        page.locator(".workspace-dialog").getByRole("button", { name: "Choose folder" }).click();
    await openFolder();
    await page.getByRole("link", { name: "Guide", exact: true }).first().click();
    const secondPage = page.locator("main").getByRole("heading", { name: "The second page" });
    await secondPage.waitFor();
    assert.equal(new URL(page.url()).pathname, new URL(hosted).pathname);
    await page.reload();
    await openFolder();
    await secondPage.waitFor();
}

export async function testSplitApplications(page, temp) {
    const staging = join(temp, "staging");
    const directory = join(temp, "nested", "Published 日本語");
    mkdirSync(staging, { recursive: true });
    mkdirSync(join(temp, "nested"), { recursive: true });
    for (const product of ["editor", "reader"])
        execFileSync(process.execPath, [cli, product, "build", "--split"], { cwd: staging });
    renameSync(staging, directory);

    const prefix = "/releases/dooc/v1/";
    const requested = new Set();
    const missing = [];
    const server = createServer((req, res) => {
        const path = new URL(req.url, "http://localhost").pathname;
        const name = path.slice(prefix.length) + (path.endsWith("/") ? "index.html" : "");
        const file = join(directory, name);
        if (!path.startsWith(prefix) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
            missing.push(path);
            res.writeHead(404).end();
            return;
        }
        requested.add(name);
        res.writeHead(200, { "Content-Type": clientContentType(name) }).end(readFileSync(file));
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    try {
        const base = `http://127.0.0.1:${server.address().port}${prefix}`;
        const urls = { editor: `${base}dooc-editor/`, reader: `${base}dooc-reader/index.html` };
        await editAndReadWorkspace(page, urls, { split: true });
        await checkReaderNavigation(page, urls.reader);
        assert.deepEqual(missing, []);
        const worker = readFileSync(
            new URL("../../dist/workspace-worker.global.js", import.meta.url),
        );
        for (const product of ["editor", "reader"]) {
            const site = `dooc-${product}`;
            assert.ok(requested.has(`${site}/index.html`));
            const [release] = readdirSync(join(directory, site, "dooc-assets"));
            const shipped = readFileSync(
                join(directory, site, "dooc-assets", release, "assets/workspace-worker.js"),
            );
            assert.ok(
                shipped.subarray(-worker.length).equals(worker),
                `Unexpected ${product} worker`,
            );
            for (const name of [
                "dooc-client.json",
                "assets/client.js",
                "assets/workspace-worker.js",
                "assets/application.css",
                "assets/fonts/udev-gothic-regular.woff2",
            ]) {
                const file = `${site}/dooc-assets/${release}/${name}`;
                assert.ok(requested.has(file), file);
            }
        }
    } finally {
        await new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections();
        });
    }
}
