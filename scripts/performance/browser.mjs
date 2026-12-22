import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { chromium } from "playwright";
import { parseApplicationOptions, runApplication } from "../../dist/server/application.js";
import { primaryArticle } from "../test/reading-surface.mjs";

async function openApplication(product, root) {
    // The workspace origin must include the selected port before the server starts.
    const probe = createServer().listen(0, "127.0.0.1");
    await once(probe, "listening");
    const { port } = probe.address();
    probe.close();
    await once(probe, "close");
    const options = parseApplicationOptions(product, ["run", root, "--port", String(port)]);
    return runApplication(options);
}

// The editor schedules its first workspace-wide validation after mounting.
// Wait for that actual request outside the timers so its Rust calls cannot
// land in a random navigation, preview or save trial.
async function initialIssues(page, url) {
    const host = new URL(url).host;
    const workspace = await page.waitForEvent(
        "websocket",
        (socket) => new URL(socket.url()).host === host,
    );
    const sent = await workspace.waitForEvent("framesent", ({ payload }) => {
        const { op, args } = JSON.parse(payload.toString());
        return op === "http" && args.method === "GET" && args.url === "/api/editor-issues";
    });
    const { id } = JSON.parse(sent.payload.toString());
    assert.ok(Number.isSafeInteger(id));
    const reply = await workspace.waitForEvent(
        "framereceived",
        ({ payload }) => JSON.parse(payload.toString()).id === id,
    );
    const { value, error } = JSON.parse(reply.payload.toString());
    assert.equal(error, undefined);
    assert.equal(value.status, 200);
    assert.deepEqual(JSON.parse(value.body), {});
}

async function visit(page, product, url, time, selected) {
    const editor = product === "editor";
    const edit = editor && (selected.has("editor-preview") || selected.has("editor-save"));
    const navigate = edit || selected.has(`${product}-navigate`);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
        if (window === window.top) localStorage.setItem("docs-edit:autosave", "0");
    });
    const issues = editor && navigate ? initialIssues(page, url) : undefined;
    const opened = time(`${product}-open`, async () => {
        await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(
            ({ selector, editor }) =>
                document.querySelector(`${selector} h1`)?.offsetHeight &&
                (!editor || document.querySelector("#cm .cm-content")?.offsetHeight),
            { selector: primaryArticle, editor },
        );
    });
    await Promise.all([opened, issues]);
    if (!navigate) {
        assert.deepEqual(errors, []);
        return;
    }
    const link = page.locator('#nav-docs .nav-row > a[href^="/concept"]').first();
    await link.waitFor();
    await time(`${product}-navigate`, async () => {
        await link.evaluate((element) => element.click());
        await page.waitForFunction(
            ({ selector, editor }) =>
                document.querySelector('#nav-docs a.cur[href^="/concept"]') &&
                document
                    .querySelector(`${selector} h2`)
                    ?.textContent.includes("Write in the form") &&
                (!editor ||
                    document
                        .querySelector("#cm .cm-content")
                        ?.textContent.includes("Authors choose")),
            { selector: primaryArticle, editor },
        );
    });
    if (edit) {
        await page.locator("#cm .cm-content").press("Control+Home");
        await time("editor-preview", async () => {
            await page.keyboard.insertText("Performance trial.\n\n");
            await page.waitForFunction(
                (selector) =>
                    document.querySelector(selector)?.textContent.includes("Performance trial."),
                primaryArticle,
            );
        });
        assert.equal(await page.locator("#save").getAttribute("data-state"), "pending");
        if (selected.has("editor-save"))
            await time("editor-save", async () => {
                await page.keyboard.press("Control+s");
                await page.waitForFunction(
                    () => document.querySelector("#save")?.dataset.state === "saved",
                );
            });
    }
    assert.deepEqual(errors, []);
}

export async function browserTrials(root, trials, time, selected) {
    const products = ["reader", "editor"].filter((product) =>
        [
            `${product}-open`,
            `${product}-navigate`,
            ...(product === "editor" ? ["editor-preview", "editor-save"] : []),
        ].some((id) => selected.has(id)),
    );
    if (!products.length) return "not run";
    const file = join(root, "dooc-docs/contents/md/concept.md");
    const source = products.includes("editor") ? readFileSync(file, "utf8") : undefined;
    const browser = await chromium.launch();
    try {
        for (const product of products) {
            for (let trial = 0; trial < trials; trial++) {
                const app = await openApplication(product, root);
                try {
                    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
                    try {
                        await visit(
                            page,
                            product,
                            `http://localhost:${app.server.address().port}/`,
                            time,
                            selected,
                        );
                        if (product === "editor" && selected.has("editor-save"))
                            assert.ok(
                                readFileSync(file, "utf8").startsWith("Performance trial.\n\n"),
                            );
                    } finally {
                        await page.close();
                    }
                } finally {
                    await app.close();
                    if (product === "editor") writeFileSync(file, source);
                }
            }
        }
        return browser.version();
    } finally {
        await browser.close();
    }
}
