import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const hasWasm = existsSync("dist/engine/rust/engine.wasm");

test("offline editor uses one worker instance and survives blocked Wasm", {
    timeout: 120000,
}, async (t) => {
    const directory = mkdtempSync(join(tmpdir(), "dooc-engine-browser-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    execFileSync(process.execPath, [resolve("dist/server/cli.js"), "editor", "build"], {
        cwd: directory,
    });
    const browser = await chromium.launch();
    t.after(() => browser.close());
    for (const blocked of hasWasm ? [false, true] : [false]) {
        const page = await browser.newPage({ offline: true });
        page.setDefaultTimeout(30000);
        await page.goto(pathToFileURL(join(directory, "dooc-editor.html")).href);
        await page.locator("#editor-open-workspace:enabled").click();
        const chooser = page.locator(".workspace-dialog");
        await chooser.getByRole("tab", { name: "New" }).click();
        await chooser.getByRole("radio", { name: "Browser storage" }).check();

        // Hold the first request so the test observes the original worker
        // before it opens any documents. The shipped script is left intact.
        await page.evaluate(() => {
            const send = Worker.prototype.postMessage;
            Worker.prototype.postMessage = function (...args) {
                if (args[0]?.op !== "initialize") return send.apply(this, args);
                Worker.prototype.postMessage = send;
                window.initializeWorker = () => send.apply(this, args);
            };
        });
        const pending = page.waitForEvent("worker");
        await chooser.getByRole("button", { name: "Create project" }).click();
        const worker = await pending;
        await worker.evaluate((blocked) => {
            const counts = { instances: 0, calls: 0, releases: 0 };
            self.engineCounts = counts;
            WebAssembly.Instance = new Proxy(WebAssembly.Instance, {
                construct(target, args) {
                    if (!WebAssembly.Module.exports(args[0]).some(({ name }) => name === "reserve"))
                        return Reflect.construct(target, args);
                    counts.instances++;
                    if (blocked) throw new Error("Wasm blocked by policy");
                    const { exports } = Reflect.construct(target, args);
                    return {
                        exports: {
                            ...exports,
                            execute() {
                                const ptr = exports.execute();
                                counts.calls++;
                                return ptr;
                            },
                            release() {
                                counts.releases++;
                                exports.release();
                            },
                        },
                    };
                },
            });
        }, blocked);
        await page.waitForFunction(() => !!window.initializeWorker);
        await page.evaluate(() => window.initializeWorker());
        const editor = page.locator("#cm .cm-content");
        await editor.fill("# Offline 🚀\n\nA **saved** document.\n");
        await editor.press("Control+s");
        await page.waitForFunction(
            () => document.querySelector("#save")?.dataset.state === "saved",
        );
        const counts = await worker.evaluate(() => self.engineCounts);
        assert.equal(counts.instances, hasWasm ? 1 : 0);
        assert.equal(counts.releases, counts.calls);
        if (hasWasm && !blocked)
            assert.ok(counts.calls > 1, "Expected repeated successful Wasm calls");
        else assert.equal(counts.calls, 0);
        await page.reload();
        await page.locator("#editor-open-workspace:enabled").click();
        await chooser.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
        await chooser.getByRole("button", { name: "Open project" }).click();
        assert.match(await editor.innerText(), /Offline 🚀/);
        await page.close();
    }
});
