import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { diffCommand } from "../../dist/server/document-diff-cli.js";
import { browserTest, open, root, start, urls } from "./browser-fixture.mjs";
import {
    testDocumentVersionDrafts,
    testDocumentVersionLayout,
    testDocumentVersionReader,
} from "./document-versions.mjs";

for (const check of [testDocumentVersionLayout, testDocumentVersionDrafts]) {
    browserTest(check.name, async (page) => {
        await open(page, urls.editor);
        await check(page);
    });
}

browserTest("The first document commit replaces the Git draft in both apps", async (editor) => {
    const project = join(root, "first-document-version");
    mkdirSync(project);
    const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
    git("init", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    writeFileSync(join(project, "dooc.yaml"), "document: { title: Guide, url: guide.md }\n");
    const source = join(project, "guide.md");
    writeFileSync(source, "Draft preview text.\n");
    const reader = await editor.context().newPage();
    await open(editor, await start("editor", "node", project));
    await open(reader, await start("reader", "node", project), false);
    const check = async (page, value, status) => {
        await page.waitForFunction(
            ([value, status]) =>
                document.querySelector(".version-select > input")?.value === value &&
                document.querySelector(".version-select > .version-status")?.textContent === status,
            [value, status],
        );
        assert.equal(await page.locator("#document-version-select").isDisabled(), true);
    };
    for (const page of [reader, editor]) {
        await check(page, "-.-.-", "Draft");
        assert.equal(await page.locator("#document-version-select option").count(), 0);
        assert.equal(new URL(page.url()).searchParams.has("version"), false);
    }
    assert.match(await reader.locator("main article").innerText(), /Draft preview text/);
    assert.equal(await reader.locator("#cm .cm-content").count(), 0);
    git("add", ".");
    git("commit", "-m", "Publish guide");
    for (const page of [reader, editor]) await check(page, "0.0.0", "latest");
    writeFileSync(source, "Later working changes.\n");
    await reader.reload();
    await check(reader, "0.0.0", "latest");
    assert.match(await reader.locator("main article").innerText(), /Draft preview text/);
});

browserTest(
    "Document versions stay stable during autosave and update after a commit",
    async (page) => {
        const project = join(root, "version-refresh");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            "version: { major: 1, minor: git, patch: git }\ndocument: { title: Guide, url: guide.md }\n",
        );
        const source = join(project, "guide.md");
        writeFileSync(source, "# Guide\n\nFirst version.\n");
        const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
        git("init", "-b", "main");
        git("config", "user.name", "Test");
        git("config", "user.email", "test@example.com");
        git("add", ".");
        git("commit", "-m", "First version");
        writeFileSync(source, "# Guide\n\nSecond version.\n");
        git("add", ".");
        git("commit", "-m", "Second version");
        await open(page, await start("editor", "node", project));
        await page.waitForFunction(() => {
            const select = document.getElementById("document-version-select");
            return select?.value === "1.0.1" && !select.disabled;
        });
        await page.evaluate(() => {
            const select = document.getElementById("document-version-select");
            const connection = __doocConnections.items.get(__doocConnections.active);
            const original = connection.client.request;
            const probe = {
                options: [...select.options],
                hold: true,
                requests: 0,
                completed: 0,
                mutations: 0,
            };
            window.versionRefreshProbe = probe;
            const observer = new MutationObserver((records) => (probe.mutations += records.length));
            observer.observe(select, {
                childList: true,
                attributes: true,
                attributeFilter: ["disabled"],
            });
            connection.client.request = async (...args) => {
                const listing = args[0] === "versions" && args[1]?.action === "list";
                if (listing || args[0] === "hello") probe.requests++;
                const data = await original(...args);
                if (listing) {
                    if (probe.hold)
                        await new Promise((resolve) => {
                            probe.release = resolve;
                        });
                    probe.completed++;
                }
                return data;
            };
        });
        await page.locator("#cm .cm-content").focus();
        await page.keyboard.press("Control+End");
        await page.keyboard.insertText("\nAutosaved paragraph.\n");
        await page.waitForFunction(() => !!window.versionRefreshProbe.release);
        assert.equal(
            await page.locator("#document-version-select").isEnabled(),
            true,
            "Background checks must keep the current version usable",
        );
        await page.evaluate(() => {
            window.versionRefreshProbe.hold = false;
            window.versionRefreshProbe.release();
        });
        await page.waitForFunction(() => window.versionRefreshProbe.completed > 0);
        assert.equal(
            await page.evaluate(() => {
                const select = document.getElementById("document-version-select");
                const probe = window.versionRefreshProbe;
                return (
                    probe.mutations === 0 &&
                    probe.options.every((option, index) => select.options[index] === option)
                );
            }),
            true,
            "Unchanged versions must preserve their options without disabling or replacing them",
        );
        assert.equal(
            await page.evaluate(() => {
                const probe = window.versionRefreshProbe;
                const before = probe.requests;
                for (let i = 0; i < 3; i++)
                    document.dispatchEvent(new Event("dooc:document-changed"));
                return probe.requests === before;
            }),
            true,
        );
        assert.match(readFileSync(source, "utf8"), /Autosaved paragraph/);
        git("add", ".");
        git("commit", "-m", "Commit the saved paragraph");
        await page.waitForFunction(
            () => document.getElementById("document-version-select")?.value === "1.0.2",
        );
    },
);

browserTest(
    "Printing a CLI diff expands file contents and references in both layouts",
    async (page) => {
        const project = join(root, "print-diff");
        mkdirSync(project);
        const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
        git("init", "-b", "main");
        const manifest = join(project, "dooc.yaml");
        writeFileSync(manifest, "document: {title: Guide, url: guide.md}\n");
        const save = (count) => {
            writeFileSync(
                join(project, "guide.md"),
                `Trips: ${count}\n\nUnchanged notes.\n\n![Trips](trips.csv#H)\n`,
            );
            writeFileSync(join(project, "trips.csv"), `Day,Trips\nSat,5\nSun,${count}\n`);
        };
        save(4);
        git("add", ".");
        git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Initial");
        save(7);
        for (const view of ["only", "all"]) {
            const html = join(root, `print-${view}.html`);
            await diffCommand([
                "--project",
                manifest,
                "--format",
                "html",
                "--view",
                view,
                "--out",
                html,
            ]);
            await page.goto(pathToFileURL(html).href);
            const notes = page
                .getByText("Unchanged notes.", { exact: true })
                .filter({ visible: true });
            const rows = page.locator('.file-card .source-lines [data-line="2"]:visible');
            const references = page.locator(".locations:visible");
            const files = page.locator(".inventory-list a:visible");
            assert.equal(await files.count(), 0);
            assert.equal(await rows.count(), 0);
            assert.equal(await references.count(), 0);
            if (view === "only") {
                const actions = page.locator(".frame-actions:has(.expand + .switch)");
                const expand = actions.locator(".expand");
                const editor = actions.locator(".switch label").first();
                const button = await expand.boundingBox();
                const tab = await editor.boundingBox();
                assert.ok(button && tab && button.x + button.width <= tab.x);
                assert.ok(Math.abs(button.y + button.height / 2 - tab.y - tab.height / 2) < 1);
                assert.equal(await notes.count(), 0);
                await expand.click();
                assert.equal(await notes.count(), 2);
                await expand.click();
                assert.equal(await notes.count(), 0);
            }
            await page.emulateMedia({ media: "print" });
            assert.equal(await files.count(), 2);
            assert.equal(await notes.count(), view === "only" ? 2 : 1);
            assert.deepEqual(await rows.allTextContents(), ["Sat,5", "Sat,5"]);
            assert.equal(await references.count(), 2);
            assert.equal(await page.locator(".expand:visible, .switch:visible").count(), 0);
            await page.emulateMedia({ media: "screen" });
            assert.equal(await files.count(), 0);
            assert.equal(await rows.count(), 0);
            assert.equal(await references.count(), 0);
        }
    },
);

browserTest("Working branch versions show a single plus from the first checkout", async (page) => {
    const project = join(root, "working-version");
    mkdirSync(project);
    const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
    git("init", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    writeFileSync(
        join(project, "dooc.yaml"),
        "version: { major: 0, minor: 4, patch: git }\ndocument: { title: Guide, url: guide.md }\n",
    );
    const commit = (text) => {
        writeFileSync(join(project, "guide.md"), text);
        git("add", ".");
        git("commit", "-m", text);
    };
    commit("First version");
    commit("Published");
    git("switch", "-c", "alice");
    const url = await start("editor", "node", project);
    const check = async () => {
        await open(page, url);
        await page.waitForFunction(
            () => document.querySelector("#document-versions input")?.value === "0.4.1+",
        );
        const select = page.locator("#document-version-select");
        assert.equal(await select.inputValue(), "0.4.1");
        assert.equal(await select.isDisabled(), true);
        assert.equal(await page.locator(".version-select > .version-status").innerText(), "");
    };
    await check();
    commit("Work in progress");
    await check();
});

for (const latest of [false, true]) {
    browserTest(`Reader versions (${latest ? "latest" : "all"})`, async (page) => {
        await open(page, latest ? urls.latest : urls.reader, false);
        await testDocumentVersionReader(page, latest);
    });
}

for (const product of ["editor", "reader"]) {
    browserTest(`Section versions (${product})`, async (page) => {
        const project = join(root, `section-${product}`);
        mkdirSync(join(project, "child"), { recursive: true });
        writeFileSync(
            join(project, "dooc.yaml"),
            "version: { major: 1, minor: 0, patch: 0 }\ndocument:\n  title: Parent\n  url: parent.md\n  children:\n    - document: { url: child/dooc.yaml }\n",
        );
        writeFileSync(join(project, "parent.md"), "Parent content.\n");
        writeFileSync(
            join(project, "child/dooc.yaml"),
            "version: { major: 4, minor: 0, patch: git }\ndocument:\n  title: Child\n  url: guide.md\n  children:\n    - document: { title: Detail, url: detail.md }\n",
        );
        writeFileSync(join(project, "child/guide.md"), "Old child content.\n");
        writeFileSync(join(project, "child/detail.md"), "Old child detail.\n");
        const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
        git("init", "-b", "main");
        git("config", "user.name", "Test");
        git("config", "user.email", "test@example.com");
        git("add", ".");
        git("commit", "-m", "Initial");
        writeFileSync(join(project, "child/guide.md"), "New child content.\n");
        writeFileSync(join(project, "child/detail.md"), "New child detail.\n");
        git("add", ".");
        git("commit", "-m", "Update child");
        const url = await start(
            product,
            "node",
            project,
            product === "reader" ? ["--versions", "*"] : [],
        );
        await open(page, url, product === "editor");
        await page.waitForFunction(
            () => document.querySelector("#document-version-select")?.value === "1.0.0",
        );
        await page.locator("#nav-docs").getByRole("link", { name: "Child", exact: true }).click();
        await page.waitForFunction(
            () => document.querySelector("#document-version-select")?.value === "4.0.1",
        );
        if (product === "editor") await testDocumentVersionDrafts(page);
        else {
            await testDocumentVersionReader(page, false);
            assert.equal(new URL(page.url()).searchParams.get("manifest"), "child/dooc.yaml");
            await page.reload();
            await page.locator("main article").filter({ hasText: "Old child detail." }).waitFor();
        }
    });
}
