import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { browserTest, open, root, start, urls } from "./browser-fixture.mjs";
import { testEditorButtons } from "./editor-buttons.mjs";
import { testEditorPresence, testWebPresence } from "./editor-presence.mjs";
import { testBrowserMcp, testWorkerModes } from "./workspace-browser.mjs";

browserTest("Embedded editor buttons call the host and expand within one sidebar row", (page) =>
    testEditorButtons(page, urls),
);

browserTest(
    "Editor presence supports manual and injected connections across independent workspaces",
    (page) => testEditorPresence(page, root, start, open),
);

browserTest(
    "Editor presence prefills partial hosting settings and leaves on browser workspace switch",
    (page) => testWebPresence(page, urls.web),
);

browserTest("Editor keeps MCP in place on reload", async (page) => {
    await open(page, urls.editor);
    const mcp = page.locator("#sidebar-display #continuous-reading + #open-mcp");
    await page.locator("#open-mcp:enabled").waitFor();
    for (const expanded of [true, false]) {
        if (!expanded) await page.locator("#nav-tools summary").click();
        const position = await mcp.boundingBox();
        const settings = Promise.withResolvers();
        await page.route(
            "**/dooc-client.json",
            async (route) => {
                await settings.promise;
                await route.continue();
            },
            { times: 1 },
        );
        await page.reload({ waitUntil: "domcontentloaded" });
        try {
            assert(await mcp.isVisible());
            assert(await mcp.isDisabled());
            assert.deepEqual(await mcp.boundingBox(), position);
        } finally {
            settings.resolve();
        }
        await page.locator("#open-mcp:enabled").waitFor();
        assert.deepEqual(await mcp.boundingBox(), position);
    }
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
