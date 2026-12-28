import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { join } from "node:path";
import {
    applications,
    blank,
    browserTest,
    inject,
    open,
    root,
    start,
    urls,
} from "./browser-fixture.mjs";
import { testEmptyManifestSettings, testManifestSettings } from "./manifest-settings.mjs";
import {
    testBrowserWorkspace,
    testSocketWorkspace,
    testUnavailableWorkspaceBranch,
} from "./workspace-browser.mjs";
import { testWorkspaceFolder } from "./workspace-folder.mjs";

browserTest("Browser workspace persistence, themes and branches", async (page) => {
    await testBrowserWorkspace(page, urls.web);
});

browserTest("Working folders open discovered documents and receive Git clones", (page) =>
    testWorkspaceFolder(page, urls.web, join(root, "clone-source")),
);

for (const product of ["editor", "reader"])
    browserTest(
        `The same ${product} can choose a folder or start with a configured workspace`,
        async (page) => {
            const project = join(root, "workspace");
            const app = product === "editor" ? urls.web : await start(product, "web", project);
            const service = await start(product, "node", project, [
                "--client-origin",
                new URL(app).origin,
            ]);
            await page.goto(app);
            if (product === "editor") await page.locator("#editor-open-workspace:enabled").click();
            const chooser = page.getByRole("dialog", { name: "Open project" });
            await chooser.getByRole("button", { name: "Choose folder" }).waitFor();
            assert.equal(
                await chooser.locator('[data-method="server"], input[name="server"]').count(),
                0,
            );
            await page.route("**/dooc-client.json", async (route) => {
                const response = await route.fetch();
                await route.fulfill({
                    response,
                    json: { ...(await response.json()), server: service },
                });
            });
            await page.reload();
            await page
                .locator(product === "editor" ? "#cm .cm-content" : "main article")
                .first()
                .waitFor();
            assert.equal(await page.locator("#workspace-chooser").count(), 0);
            if (product === "reader")
                assert.equal(await page.locator("#cm .cm-content").count(), 0);
        },
    );

browserTest(
    "A CLI editor can switch from its project to a writable device folder",
    async (page) => {
        const project = join(root, "cli-folder-switch");
        mkdirSync(project);
        writeFileSync(join(project, "dooc.yaml"), "document: {title: Original, url: guide.md}\n");
        writeFileSync(join(project, "guide.md"), "Original CLI document");
        await open(page, await start("editor", "node", project));
        await page.evaluate(async () => {
            const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(
                "device",
                { create: true },
            );
            for (const [name, text] of [
                ["dooc.yaml", "document: {title: Folder, url: guide.md}\n"],
                ["guide.md", "Device folder document"],
            ]) {
                const file = await directory.getFileHandle(name, { create: true });
                const output = await file.createWritable();
                await output.write(text);
                await output.close();
            }
            window.showDirectoryPicker = async ({ mode }) => {
                if (mode !== "readwrite") throw new Error("Expected write access");
                return directory;
            };
        });
        await page.locator("#editor-open-workspace").click();
        const chooser = page.getByRole("dialog", { name: "Open project" });
        assert.equal(
            await chooser
                .getByRole("tab", { name: "Folder", exact: true })
                .getAttribute("aria-selected"),
            "true",
        );
        await chooser.getByRole("button", { name: "Choose folder", exact: true }).click();
        const editor = page.locator("#cm .cm-content");
        await editor.filter({ hasText: "Device folder document" }).waitFor();
        await editor.fill("Saved to the selected folder");
        await editor.press("Control+s");
        await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
        assert.equal(
            await page.evaluate(async () => {
                const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(
                    "device",
                );
                return (await (await directory.getFileHandle("guide.md")).getFile()).text();
            }),
            "Saved to the selected folder\n",
        );
        assert.equal(readFileSync(join(project, "guide.md"), "utf8"), "Original CLI document");
    },
);

browserTest("A server-only reader connects to its configured workspace", async (page) => {
    await page.route("**/dooc-client.json", (route) =>
        route.fulfill({ json: { worker: false, readOnly: true, server: urls.reader } }),
    );
    await page.goto(urls.reader);
    await page.locator("main article").first().waitFor();
    assert.equal(await page.locator("#workspace-chooser").count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("dooc.browser.workspaces")), null);
});

browserTest("Socket workspace branches and unavailable workspaces", async (page) => {
    const project = join(root, "branches");
    mkdirSync(project);
    const git = (...args) =>
        execFileSync("git", ["-C", project, ...args], {
            env: Object.fromEntries(
                Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
            ),
            stdio: "pipe",
        });
    git("init", "-b", "main");
    git("config", "user.name", "Workspace Test");
    git("config", "user.email", "fixture@dooc.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", devNull);
    writeFileSync(
        join(project, "dooc.yaml"),
        "system: { default_lang: eng }\ndocument: { title: Guide, url: guide.md }\n",
    );
    const guide = join(project, "guide.md");
    writeFileSync(guide, "# Workspace guide\n");
    git("add", "dooc.yaml", "guide.md");
    git("commit", "-m", "Create feature workspace");
    git("branch", "feature");
    writeFileSync(guide, "# Main workspace guide\n");
    git("commit", "-am", "Update the main guide");
    git("switch", "-c", "unavailable");
    git("rm", "dooc.yaml");
    git("commit", "-m", "Remove workspace manifest");
    git("switch", "main");
    await testSocketWorkspace(page, await start("editor", "node", project));
    await testUnavailableWorkspaceBranch(page, "unavailable");
});

browserTest("Browser extension storage", async (page) => {
    const file = join(root, "sample-extension.zip");
    execFileSync(process.execPath, ["--import", "tsx", "scripts/build/sample-extension.mjs", file]);
    await blank(page);
    await inject(page, "extensions");
    await page.evaluate(
        (data) =>
            window.testExtensionStorage(
                new File(
                    [Uint8Array.from(atob(data), (character) => character.charCodeAt(0))],
                    "sample-extension.zip",
                ),
            ),
        readFileSync(file).toString("base64"),
    );
});

browserTest(
    "Development editor and reader share saved content and mounted navigation",
    async (page) => {
        const project = join(root, "development");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            `system:
  default_lang: eng
document:
  title: Development
  url: guide.md
  icon: {light: icon.svg, dark: dark.svg}
  children:
    - document:
        title: Details
        url: details.md
`,
        );
        const source = join(project, "guide.md");
        const icon = join(project, "icon.svg");
        writeFileSync(icon, '<svg viewBox="0 0 8 8"><circle r="1"/></svg>');
        writeFileSync(join(project, "dark.svg"), '<svg viewBox="0 0 8 8"><circle r="3"/></svg>');
        writeFileSync(source, "Shared development document.\n");
        writeFileSync(join(project, "details.md"), "Development details.\n");
        const editorUrl = await start("editor", "node", project, [], true);
        const readerUrl = await start("reader", "node", project, [], true);
        const readerApplication = applications.at(-1);
        assert.notEqual(new URL(editorUrl).port, new URL(readerUrl).port);
        const reader = await page.context().newPage();
        const errors = [];
        reader.on("pageerror", (error) => errors.push(error.message));
        await open(page, editorUrl);
        await open(reader, readerUrl, false);
        assert.equal(await reader.locator("#cm").count(), 0);
        assert.equal(await reader.title(), "Development");
        const favicon = await reader
            .locator('head link[data-document-icon="light"]')
            .getAttribute("href");
        assert.match(Buffer.from(favicon.split(",")[1], "base64").toString(), /<circle r="1"\/>/);
        const editor = page.locator("#cm .cm-content");
        await editor.focus();
        await page.keyboard.press("Control+End");
        await page.keyboard.insertText("\nShared saved edit.");
        await editor.press("Control+s");
        await page.waitForFunction(() => document.getElementById("save").dataset.state === "saved");
        await reader.waitForFunction(() =>
            document.querySelector("main article")?.textContent.includes("Shared saved edit."),
        );
        assert(readFileSync(source, "utf8").includes("Shared saved edit."));
        await reader.locator(".nav-row a", { hasText: "Details" }).click();
        await reader.waitForFunction(() =>
            document.querySelector("main article")?.textContent.includes("Development details."),
        );
        assert.equal(new URL(reader.url()).pathname, "/details");
        assert.equal(await reader.title(), "Development");
        assert.equal(
            await reader.locator('head link[data-document-icon="light"]').getAttribute("href"),
            favicon,
        );
        await reader.locator("#site-title").click();
        await reader.waitForURL((url) => url.pathname === "/");
        await reader.locator('#site-title[aria-current="page"]').waitFor();
        writeFileSync(source, "Updated from the shared development source.\n");
        for (const current of [page, reader])
            await current.waitForFunction(() =>
                document
                    .querySelector("main article")
                    ?.textContent.includes("Updated from the shared development source."),
            );
        assert(
            (await editor.textContent()).includes("Updated from the shared development source."),
        );
        writeFileSync(icon, '<svg viewBox="0 0 8 8"><circle r="2"/></svg>');
        await reader.waitForFunction(() =>
            atob(
                document.querySelector('head link[data-document-icon="light"]').href.split(",")[1],
            ).includes('<circle r="2"/>'),
        );
        writeFileSync(join(project, "dark.svg"), '<svg viewBox="0 0 8 8"><circle r="4"/></svg>');
        await reader.waitForFunction(() =>
            [
                document.querySelector('head link[data-document-icon="dark"]')?.href,
                document.querySelector('#site-icon-slot img[data-theme-variant="dark"]')?.src,
            ].every((source) => source && atob(source.split(",")[1]).includes('<circle r="4"/>')),
        );
        assert.equal(await reader.title(), "Development");
        assert.deepEqual(errors, []);
        await reader.close();
        await readerApplication.close();
        assert.equal((await fetch(editorUrl)).status, 200);
    },
);

for (const dirty of [false, true]) {
    browserTest(
        `Manifest hot reload preserves ${dirty ? "unsaved" : "saved"} content`,
        async (page) => {
            const project = join(root, dirty ? "hmr-dirty" : "hmr-clean");
            mkdirSync(join(project, "contents/md"), { recursive: true });
            const manifest = join(project, "dooc.yaml");
            const source = join(project, "contents/md/guide.md");
            const writeManifest = (title, extra = false) =>
                writeFileSync(
                    manifest,
                    `system:\n  default_lang: eng\ndocument:\n  sidebar:\n    title: {eng: Test site}\n  children:\n    - document:\n        url: contents/md/guide.md\n        title: ${title}\n${extra ? "    - document:\n        url: contents/md/extra.md\n        title: Extra page\n" : ""}`,
                );
            writeManifest("Old title");
            writeFileSync(source, "Original body.\n");
            writeFileSync(join(project, "contents/md/extra.md"), "Extra body.\n");
            const url = await start("editor", "node", project);
            await open(page, new URL("guide", url).href);
            await page.evaluate(() => {
                const autosave = document.getElementById("opt-autosave");
                autosave.checked = false;
                autosave.dispatchEvent(new Event("change"));
                window.hmrDocument = document;
            });
            const editor = page.locator("#cm .cm-content");
            if (dirty) {
                await editor.focus();
                await page.keyboard.press("Control+End");
                await page.keyboard.insertText("\nUnsaved paragraph.");
                await page.keyboard.press("Shift+Home");
            }
            const content = await editor.textContent();
            const selection = await page.evaluate(() => getSelection().toString());
            writeManifest("New title", true);
            await page.waitForFunction(() => document.title === "New title — Test site");
            await page.waitForFunction(() =>
                document.querySelector("#nav-docs")?.textContent.includes("Extra page"),
            );
            assert.equal(await editor.textContent(), content);
            assert.equal(await page.evaluate(() => getSelection().toString()), selection);
            assert.equal(await page.evaluate(() => window.hmrDocument === document), true);
            assert.equal(
                await page.locator("#nav-docs a.cur .nav-label").textContent(),
                "New title",
            );
            assert.equal(await page.locator("main h1").count(), 0);
            assert.equal(readFileSync(source, "utf8"), "Original body.\n");
            if (dirty) {
                await page.keyboard.press("Control+z");
                assert(!(await editor.textContent()).includes("Unsaved paragraph."));
                await page.keyboard.press("Control+Shift+z");
                assert((await editor.textContent()).includes("Unsaved paragraph."));
            } else {
                await editor.focus();
                await page.keyboard.press("Control+End");
                await page.keyboard.insertText("\nSaved paragraph.");
            }
            await page.locator("#save").click();
            await page.waitForFunction(
                () => document.getElementById("save").dataset.state === "saved",
            );
            assert(
                readFileSync(source, "utf8").includes(
                    dirty ? "Unsaved paragraph." : "Saved paragraph.",
                ),
            );
            assert(readFileSync(manifest, "utf8").includes("title: New title"));
            assert(!readFileSync(manifest, "utf8").includes("title: Old title"));
        },
    );
}

browserTest(
    "manifest settings complete paths, preserve drafts, and reject conflicting saves",
    async (page) => {
        const project = join(root, "manifest-settings");
        mkdirSync(join(project, "contents/md"), { recursive: true });
        writeFileSync(
            join(project, "dooc.yaml"),
            "system:\n  default_lang: eng\ndocument:\n  title: Manifest settings\n  url: contents/md/guide.md\n  icon: {light: light.svg, dark: dark.svg}\n",
        );
        writeFileSync(join(project, "contents/md/guide.md"), "Guide body.\n");
        for (const theme of ["light", "dark"])
            writeFileSync(
                join(project, `${theme}.svg`),
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>',
            );
        await testManifestSettings(page, await start("editor", "node", project), project);
    },
);

browserTest(
    "manifest settings work without Markdown pages and preserve named manifests",
    async (page) => {
        const project = join(root, "empty-manifest");
        mkdirSync(project);
        const file = join(project, "team.dooc.yaml");
        writeFileSync(file, "document: {title: Empty workspace}\n");
        await testEmptyManifestSettings(page, await start("editor", "node", file), file);
        assert.equal(existsSync(join(project, "dooc.yaml")), false);
    },
);
