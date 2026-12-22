import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { observeNextWorkspaceWorker } from "./engine-probe.mjs";

test("offline editor requires Rust before storage and waits for retry after engine failures", {
    timeout: 120000,
}, async (t) => {
    const directory = mkdtempSync(join(tmpdir(), "dooc-engine-browser-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    execFileSync(process.execPath, [resolve("dist/server/cli.js"), "editor", "build"], {
        cwd: directory,
    });
    const browser = await chromium.launch();
    t.after(() => browser.close());
    for (const mode of ["healthy", "blocked", "exhausted", "trap"]) {
        const page = await browser.newPage({ offline: true });
        page.setDefaultTimeout(30000);
        await page.goto(pathToFileURL(join(directory, "dooc-editor.html")).href);
        await page.locator("#editor-open-workspace:enabled").click();
        const chooser = page.locator(".workspace-dialog");
        await chooser.getByRole("tab", { name: "New" }).click();
        await chooser.getByRole("radio", { name: "Browser storage" }).check();

        const worker = await observeNextWorkspaceWorker(
            page,
            () => chooser.getByRole("button", { name: "Create project" }).click(),
            mode,
        );
        const editor = page.locator("#cm .cm-content");
        if (mode === "blocked") {
            const error = chooser.locator('[role="status"][data-error]');
            await error.waitFor();
            assert.match(await error.textContent(), /Wasm blocked by policy/);
            assert.equal(await editor.count(), 0);
            const databases = await page.evaluate(() => indexedDB.databases());
            assert.ok(!databases.some(({ name }) => name === "dooc-workspaces"));
            await page.close();
            continue;
        }
        if (mode === "exhausted" || mode === "trap") {
            // Routing errors must reach the user before another request can run.
            const retry = page.getByRole("button", { name: "Retry", exact: true });
            await retry.waitFor();
            assert.match(await page.locator("#client-loading").innerText(), /Could not load/);
            assert.equal(await editor.count(), 0);
            const failed = await worker.evaluate(() => self.engineCounts);
            assert.equal(failed.instances, 1);
            assert.equal(failed.allocations, mode === "exhausted" ? 1 : 2);
            assert.equal(failed.calls, mode === "exhausted" ? 0 : 2);
            assert.equal(failed.releases, failed.calls);
            await retry.click();
        }
        await editor.fill("# Offline 🚀\n\nA **saved** document.\n");
        await editor.press("Control+s");
        await page.waitForFunction(
            () => document.querySelector("#save")?.dataset.state === "saved",
        );
        const counts = await worker.evaluate(() => self.engineCounts);
        assert.equal(counts.instances, mode === "trap" ? 2 : 1);
        assert.equal(counts.releases, counts.calls);
        assert.ok(counts.calls > 2, "Expected repeated successful Wasm calls");
        assert.equal(counts.allocations, counts.calls + Number(mode === "exhausted"));
        assert.equal(counts.errors, 0);
        await page.reload();
        await page.locator("#editor-open-workspace:enabled").click();
        await chooser.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
        await chooser.getByRole("button", { name: "Open project" }).click();
        assert.equal((await editor.innerText()).match(/Offline 🚀/g)?.length, 1);
        await page.close();
    }
});
