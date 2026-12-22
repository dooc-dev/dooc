// Run the unmodified packaged workspace worker offline. Timers live in the
// page so the browser automation transport is outside the round trip.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { fileDocumentId } from "../../dist/engine/core/files.js";
import { observeWorkerEngine } from "../test/engine-probe.mjs";
import { summarize } from "./report.ts";

const { values } = parseArgs({ options: { samples: { type: "string" } } });
const samples = Number(values.samples ?? 5);
assert.ok(Number.isSafeInteger(samples) && samples > 0, "Expected a positive sample count");
const stamp = JSON.parse(readFileSync("dist/build-profile.json", "utf8"));
execFileSync(process.execPath, ["scripts/build/profile.mjs", stamp.profile, "--verify"], {
    stdio: "inherit",
});
const expected = ["wasm", "combined"].includes(stamp.profile);
const program = readFileSync("dist/workspace-worker.global.js", "utf8");
const hash = (text) => createHash("sha256").update(text).digest("hex");
const file = `${fileDocumentId("content/welcome.md")}.md`;
const draft = Array.from(
    { length: 48 },
    (_, i) =>
        `## Section ${i}\n\nA **bold** label and an *example* with 東京 🚀.\n\n- One\n- Two\n`,
).join("\n");
const directory = mkdtempSync(join(tmpdir(), "dooc-worker-"));
let browser;

async function start(page) {
    const pending = page.waitForEvent("worker");
    const elapsed = await page.evaluate(async () => {
        const url = window.programUrl;
        const start = performance.now();
        const active = new Worker(url);
        window.active = active;
        let sequence = 0;
        window.late = [];
        const callbacks = new Map();
        window.call = (op, args) =>
            new Promise((resolve, reject) => {
                const id = ++sequence;
                const timeout = setTimeout(
                    () => reject(new Error(`Worker timeout on ${op}`)),
                    60000,
                );
                callbacks.set(id, (reply) => {
                    clearTimeout(timeout);
                    if (reply.error) reject(new Error(reply.error));
                    else resolve(reply.value);
                });
                active.postMessage({ id, op, args });
            });
        active.onmessage = ({ data }) => {
            if (!Number.isInteger(data.id)) return;
            const callback = callbacks.get(data.id);
            callbacks.delete(data.id);
            if (callback) callback(data);
            else window.late.push(data.id);
        };
        const hello = await window.call("hello", {});
        if (hello.protocol !== 1 || !hello.ops.includes("http"))
            throw new Error("Unexpected worker");
        return performance.now() - start;
    });
    const worker = await pending;
    await worker.evaluate(observeWorkerEngine);
    return { worker, elapsed };
}

async function trial(page, name, create) {
    const { worker, elapsed } = await start(page);
    const init = await page.evaluate(
        async ({ name, create }) => {
            const start = performance.now();
            await window.call("initialize", { directory: { kind: "indexeddb", name }, create });
            return performance.now() - start;
        },
        { name, create },
    );

    // Dispatch both messages in one task. The cancellation must win before
    // the queued preview starts, even on very fast machines.
    await worker.evaluate((file) => {
        const args = {
            method: "POST",
            url: "/api/render",
            headers: {},
            body: JSON.stringify({ file, body: "Cancelled draft" }),
        };
        self.dispatchEvent(new MessageEvent("message", { data: { id: -1, op: "http", args } }));
        self.dispatchEvent(new MessageEvent("message", { data: { cancel: -1 } }));
    }, file);
    const replies = await page.evaluate(
        async ({ file, draft }) => {
            const request = async (url, body = "") => {
                const args = { url, method: body ? "POST" : "GET", headers: {}, body };
                const start = performance.now();
                const response = await window.call("http", args);
                const ms = performance.now() - start;
                if (response.status !== 200) throw new Error(String(response.body).slice(0, 300));
                return { ms, body: response.body };
            };
            const preview = (title) =>
                request("/api/render", JSON.stringify({ file, body: `# ${title}\n\n${draft}` }));
            const first = await preview("First");
            const second = await preview("Second");
            const index = await request("/api/search");
            return { first, second, index, late: window.late };
        },
        { file, draft },
    );
    const metrics = await worker.evaluate(() => self.engineCounts);
    await page.evaluate(() => window.active.terminate());
    assert.deepEqual(replies.late, []);
    assert.equal(metrics.instances, Number(expected));
    assert.equal(metrics.releases, metrics.calls);
    assert.equal(metrics.allocations, metrics.calls);
    assert.equal(metrics.errors, 0);
    if (expected) assert.ok(metrics.calls > 1 && metrics.memory_bytes && metrics.output_bytes);
    else assert.equal(metrics.calls, 0);
    const summaries = {};
    for (const [key, title] of [
        ["first", "First"],
        ["second", "Second"],
    ]) {
        const { html, errors, toc, saved, raw } = JSON.parse(replies[key].body);
        assert.equal(saved, false);
        assert.deepEqual(errors, []);
        assert.equal(toc.length, 49);
        assert.ok(
            html.includes(title) && html.includes("<strong>bold</strong>") && html.includes("東京"),
        );
        summaries[key] = hash(JSON.stringify({ html, toc, raw }));
    }
    const index = JSON.parse(replies.index.body);
    assert.ok(index.some((item) => item.text.includes("Write your first document")));
    assert.ok(
        !replies.index.body.includes("Cancelled draft") &&
            !replies.index.body.includes("Section 47"),
    );
    summaries.search = hash(replies.index.body);
    return {
        startup_ms: elapsed,
        initialize_ms: init,
        first_preview_ms: replies.first.ms,
        next_preview_ms: replies.second.ms,
        search_ms: replies.index.ms,
        response_bytes: Buffer.byteLength(replies.second.body),
        metrics,
        summaries,
    };
}

try {
    browser = await chromium.launch();
    const home = join(directory, "index.html");
    writeFileSync(home, "<!doctype html><meta charset=utf-8><title>Offline worker check</title>");
    const page = await browser.newPage({ offline: true });
    await page.goto(pathToFileURL(home).href);
    await page.evaluate((text) => {
        window.programUrl = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
    }, program);
    const rows = [];
    for (let i = 0; i < samples; i++) {
        const name = `offline-${i}`;
        const fresh = await trial(page, name, true);
        const reopened = await trial(page, name, false);
        assert.deepEqual(reopened.summaries, fresh.summaries);
        if (rows.length) assert.deepEqual(fresh.summaries, rows[0].fresh.summaries);
        rows.push({ fresh, reopened });
    }
    const medians = {};
    for (const kind of ["fresh", "reopened"]) {
        medians[kind] = Object.fromEntries(
            Object.keys(rows[0][kind])
                .filter((key) => key.endsWith("_ms"))
                .map((key) => [
                    key,
                    summarize(
                        rows.map((row) => row[kind][key]),
                        expected ? "Wasm" : "TypeScript",
                    ).median_ms,
                ]),
        );
    }
    const measured_at = new Date().toISOString();
    const output = join("build/performance", measured_at.replaceAll(":", "-"));
    const report = {
        measured_at,
        samples,
        stamp,
        chromium: browser.version(),
        cpu: cpus()[0]?.model,
        inputs: hash(draft),
        medians,
        rows,
    };
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, "worker.json"), `${JSON.stringify(report, null, 2)}\n`, {
        flag: "wx",
    });
    console.table(medians);
    console.log(`Saved ${join(output, "worker.json")}`);
} finally {
    await browser?.close();
    rmSync(directory, { recursive: true, force: true });
}
