import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";
import { parseApplicationOptions, runApplication } from "../../dist/server/application.js";
import { widgetOptions } from "../build/widgets.mjs";
import { createDevWorkspace } from "../dev-workspace.ts";

export const root = mkdtempSync(join(tmpdir(), "dooc-browser-test-"));
export const applications = [];
export const urls = {};
const styles = {};
let browser;

export async function start(product, runtime, project, extra = [], development = false) {
    const probe = createServer();
    await new Promise((resolve, reject) => {
        probe.once("error", reject);
        probe.listen(0, "127.0.0.1", resolve);
    });
    const { port } = probe.address();
    await new Promise((resolve, reject) =>
        probe.close((error) => (error ? reject(error) : resolve())),
    );
    const options = parseApplicationOptions(product, [
        "run",
        ...(runtime === "node" ? [project] : []),
        "--port",
        String(port),
        ...extra,
    ]);
    applications.push(await runApplication(options, development));
    return `http://localhost:${port}/`;
}

export async function open(page, url, editor = true) {
    await page.goto(url);
    await page.waitForSelector(editor ? "#cm .cm-content" : "main article");
    await page.evaluate(() => document.fonts.ready);
}

export async function waitForCollapsedSidebar(page) {
    await page.waitForFunction(() => {
        const sidebar = document.getElementById("sidebar");
        // The border and integer rounding let clientWidth reach 52 while still moving.
        return (
            document.body.classList.contains("sidebar-closed") &&
            sidebar.getBoundingClientRect().width === 52 &&
            !sidebar
                .getAnimations({ subtree: true })
                .some((animation) => animation.transitionProperty === "width")
        );
    });
}

before(
    async () => {
        const project = join(root, "workspace");
        createDevWorkspace(project);
        urls.editor = await start("editor", "node", project);
        urls.reader = await start("reader", "node", project, ["--versions", "*"]);
        urls.latest = await start("reader", "node", project);
        urls.web = await start("editor", "web", project);
        browser = await chromium.launch();
    },
    { timeout: 120_000 },
);

after(async () => {
    try {
        await browser?.close();
        for (const application of applications) await application.close();
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

export function browserTest(name, run, options = {}) {
    test(name, { timeout: 120_000 }, async (t) => {
        const context = await browser.newContext({
            viewport: { width: 1440, height: 1000 },
            ...options,
        });
        // Keep the shared playground, but release each case's private servers and file watchers.
        const shared = applications.length;
        t.after(async () => {
            await context.close();
            for (const application of applications.splice(shared)) await application.close();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(30_000);
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await run(page);
        assert.deepEqual(errors, [], "Browser scripts must not raise uncaught errors");
    });
}

export async function inject(page, file) {
    const result = await build({
        ...widgetOptions("ui-client.ts"),
        entryPoints: [fileURLToPath(new URL(`${file}.mjs`, import.meta.url))],
        bundle: true,
        write: false,
        format: "iife",
    });
    await page.addScriptTag({ content: result.outputFiles[0].text });
}

export async function blank(page, mode = "editor") {
    // Only blank-page scenarios need styles from a running application.
    if (!(mode in styles)) {
        const source = await browser.newPage();
        try {
            await open(source, urls[mode], mode === "editor");
            styles[mode] = await source
                .locator("style")
                .evaluateAll((elements) => elements.map((element) => element.outerHTML).join(""));
        } finally {
            await source.close();
        }
    }
    const url = new URL("__browser-test", urls[mode]).href;
    await page.route(url, (route) =>
        route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><head><meta charset="utf-8">${styles[mode]}<script src="/assets/controls.js"></script></head><body class="${mode === "editor" ? "edit" : ""}"></body></html>`,
        }),
    );
    await page.goto(url);
}

/** Run the functions a bundled page script defines, each on its own blank page. */
export function injectedTests(files, mode = "editor") {
    for (const [file, names] of Object.entries(files))
        for (const name of names)
            browserTest(name, async (page) => {
                await blank(page, mode);
                await page.route("https://preview.example/**", (route) =>
                    route.fulfill({ contentType: "text/html", body: "<h1>External page</h1>" }),
                );
                await inject(page, file);
                await page.evaluate((name) => window[name](), name);
            });
}

/** Run functions from bundled page scripts inside the open editor. */
export function editorTests(files) {
    for (const [file, name] of Object.entries(files))
        browserTest(name, async (page) => {
            await open(page, urls.editor);
            await inject(page, file);
            await page.evaluate((name) => window[name](), name);
        });
}
