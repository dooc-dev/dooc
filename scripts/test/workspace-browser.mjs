import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { toggleSplitView } from "./editor-layout.mjs";

export async function testBrowserMcp(page, url) {
    const calls = [];
    page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/relay/")) calls.push(request.url());
    });
    await page.goto(url);
    await page.locator("#editor-open-workspace").click();
    await page.getByRole("tab", { name: "New", exact: true }).click();
    await page.getByRole("radio", { name: "Browser storage" }).check();
    const names = () =>
        page.evaluate(async () =>
            (await (document.modelContext ?? navigator.modelContext).getTools()).map(
                (tool) => tool.name,
            ),
        );
    assert.deepEqual(await names(), []);
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Create project", exact: true })
        .click();
    await page.locator("#sidebar-display #continuous-reading + #open-mcp:enabled").waitFor();
    const call = (name, args) =>
        page.evaluate(
            async ({ name, args }) => {
                const context = document.modelContext ?? navigator.modelContext;
                const tool = (await context.getTools()).find((item) => item.name === name);
                const result = await context.executeTool(
                    tool,
                    document.modelContext ? args : JSON.stringify(args),
                );
                return typeof result === "string" ? JSON.parse(result) : result;
            },
            { name, args },
        );
    const available = await names();
    assert.ok(available.includes("write_doc"));
    assert.ok(!available.includes("git"));
    const { docs } = await call("list_docs", {});
    const id = docs[0].id;
    const content = "# Written through WebMCP\n";
    assert.equal((await call("write_doc", { id, content })).id, id);
    assert.equal((await call("read_doc", { id })).raw, content);
    const trigger = page.getByRole("button", { name: "MCP connection", exact: true });
    const picker = page.locator("#mcp-picker");
    const mode = (name) => picker.getByRole("menuitemradio", { name, exact: true });
    const address = picker.getByLabel("Relay URL");
    await trigger.click();
    await page.locator("#mcp-picker:popover-open").waitFor();
    assert.equal(await page.locator("dialog:modal").count(), 0);
    assert.equal(await trigger.getAttribute("aria-expanded"), "true");
    assert.match(await picker.innerText(), /extensions can use the active workspace directly/);
    assert.equal(await mode("On").getAttribute("aria-checked"), "true");
    assert.equal(await address.isVisible(), false);
    await trigger.click();
    assert.equal(await picker.isVisible(), false);
    await trigger.press("ArrowDown");
    await page.locator('#mcp-picker [aria-checked="true"]:focus').waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await picker.isVisible(), false);
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    assert(await trigger.evaluate((button) => button === document.activeElement));
    assert.deepEqual(await names(), []);
    await trigger.click();
    assert.equal(await mode("Off").getAttribute("aria-checked"), "true");
    await page.locator("#sidebar-theme").click();
    assert.equal(await picker.isVisible(), false);
    await page.locator('#theme-picker [data-value="dark"]').click();
    await trigger.click();
    assert.equal(await picker.evaluate((el) => getComputedStyle(el).colorScheme), "dark");
    await mode("Relay").click();
    await address.fill("http://example.com");
    await picker.getByRole("button", { name: "Connect relay" }).click();
    assert.match(await picker.getByRole("status").innerText(), /HTTPS origin/);
    assert.deepEqual(calls, []);
    await address.press("Escape");
    assert.equal(await picker.isVisible(), false);
    await trigger.click();
    assert.equal(await mode("Relay").getAttribute("aria-checked"), "true");
    await mode("On").click();
    assert.equal(await picker.isVisible(), false);
    assert.equal(await address.isVisible(), false);
    assert.deepEqual(await names(), available);
    const added = await call("add_doc", { id: "agent-note", title: "Agent note" });
    assert.equal(typeof added.id, "string");
    for (const approve of [false, true]) {
        const deletion = call("delete_doc", { id: added.id });
        const review = page.getByRole("dialog", { name: "Confirm deletion" });
        await review
            .getByRole("button", { name: approve ? "Delete" : "Cancel", exact: true })
            .click();
        const result = await deletion;
        assert.equal(!!result.error, !approve);
        assert.equal(
            (await call("list_docs", {})).docs.some((doc) => doc.id === added.id),
            !approve,
        );
    }
    // A relay address and an older installation's last active project do not select a workspace.
    await page.evaluate(() => {
        const [saved] = JSON.parse(localStorage.getItem("dooc.browser.workspaces"));
        localStorage.setItem("dooc.client.active", saved.id);
    });
    await page.route("**/dooc-client.json", async (route) => {
        const response = await route.fetch();
        await route.fulfill({
            response,
            json: { ...(await response.json()), relayUrl: new URL(url).origin },
        });
    });
    await page.reload();
    await page.locator("body[data-empty-editor] #editor-open-workspace:enabled").click();
    await page.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Open project", exact: true })
        .click();
    await page.locator("#sidebar-display #continuous-reading + #open-mcp:enabled").waitFor();
    assert.equal((await call("read_doc", { id })).raw, content);
    assert.deepEqual(calls, []);

    // Use a local mock so no credentials or workspace content leave the browser.
    await page.route("**/relay/pair", (route) =>
        route.fulfill({
            json: { browser: "test-browser", mcp: "test-command" },
        }),
    );
    await page.route("**/relay/poll", (route) =>
        route.fulfill({
            status: 401,
            json: { error: "Test relay stopped" },
        }),
    );
    await page.route("**/relay/connection", (route) => route.fulfill({ status: 204 }));
    await trigger.click();
    await mode("Relay").click();
    assert.equal(await address.inputValue(), new URL(url).origin);
    assert.deepEqual(calls, []);
    const poll = page.waitForRequest("**/relay/poll");
    await picker.getByRole("button", { name: "Connect relay" }).click();
    assert.equal((await poll).headers().authorization, "Bearer test-browser");
    assert.match(await picker.locator("textarea").inputValue(), /Bearer test-command/);
    await page.keyboard.press("Escape");
    assert.equal(await picker.locator("textarea").inputValue(), "");
    await trigger.click();
    assert.match(await picker.locator("textarea").inputValue(), /Bearer test-command/);
    const disconnect = page.waitForRequest("**/relay/connection");
    await mode("Off").click();
    assert.equal((await disconnect).method(), "DELETE");
    assert.deepEqual(await names(), []);
}

export async function testWorkerModes(page, url, readOnly, mcp) {
    await page.goto(url);
    assert.equal(await page.locator("#open-mcp").isVisible(), mcp && !readOnly);
    const result = await page.evaluate(
        async ({ readOnly, mcp }) => {
            const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(
                "worker-modes",
                { create: true },
            );
            for (const [file, content] of Object.entries({
                "dooc.yaml":
                    "system: { default_lang: eng }\ndocument: { title: Guide, url: guide.md }\n",
                "guide.md": "# Original\n",
                "preview.bin": new Uint8Array([0, 255, 13, 10]),
            })) {
                const writer = await (
                    await directory.getFileHandle(file, { create: true })
                ).createWritable();
                await writer.write(content);
                await writer.close();
            }
            const worker = new Worker("/assets/workspace-worker.js");
            const pending = new Map();
            let id = 0;
            worker.onmessage = ({ data }) => {
                pending.get(data.id)?.resolve(data);
                pending.delete(data.id);
            };
            worker.onerror = (event) => {
                for (const request of pending.values()) request.reject(new Error(event.message));
                pending.clear();
            };
            const request = (op, args = {}) =>
                new Promise((resolve, reject) => {
                    pending.set(++id, { resolve, reject });
                    worker.postMessage({ id, op, args });
                });
            const saved = async (file) => {
                try {
                    return await (await (await directory.getFileHandle(file)).getFile()).text();
                } catch (error) {
                    if (error.name === "NotFoundError") return null;
                    throw error;
                }
            };
            try {
                const hello = await request("hello");
                const initialized = await request("initialize", {
                    directory,
                    readOnly: !readOnly,
                    mcp: !mcp,
                });
                const save = await request("http", {
                    method: "POST",
                    url: "/api/textfile",
                    headers: {},
                    body: JSON.stringify({
                        action: "save",
                        file: "saved.txt",
                        content: "Saved",
                        base: null,
                    }),
                });
                const download =
                    !readOnly &&
                    (await request("http", {
                        method: "GET",
                        url: "/api/download?page=/&format=html",
                        headers: {},
                        body: "",
                    }));
                const html = download?.value?.body;
                const hashes = readOnly
                    ? undefined
                    : await request("files", { action: "hashes", paths: ["guide.md"] });
                const read = await request("mcp", {
                    name: "read_file",
                    args: { file: "guide.md" },
                });
                const write = await request("mcp", {
                    name: "write_file",
                    args: { file: "mcp.txt", content: "MCP saved", base: null },
                });
                return {
                    hello,
                    initialized,
                    viewerFile: await request("http", {
                        method: "GET",
                        url: "/api/viewer-file?file=preview.bin",
                        headers: {},
                        body: "",
                    }),
                    save,
                    hashes,
                    embeddedReader:
                        typeof html === "string" &&
                        html.includes("data:font/woff2;base64,") &&
                        html.includes("SIL OPEN FONT LICENSE") &&
                        !html.includes("/assets/fonts/"),
                    read,
                    write,
                    saved: await saved("saved.txt"),
                    mcpSaved: await saved("mcp.txt"),
                };
            } finally {
                worker.terminate();
            }
        },
        { readOnly, mcp },
    );
    assert.equal(result.hello.value.ops.includes("mcp"), mcp);
    assert.equal(result.initialized.error, undefined);
    assert.equal(result.viewerFile.value.status, 200);
    assert.deepEqual(result.viewerFile.value.body, [0, 255, 13, 10]);
    if (readOnly) assert.match(result.save.error, /read-only/);
    else {
        assert.equal(result.save.value.status, 200);
        assert.ok(
            result.embeddedReader,
            "HTML from the browser workspace embeds the reader font and license",
        );
        assert.equal(
            result.hashes.value["guide.md"],
            createHash("sha256").update("# Original\n").digest("hex"),
        );
    }
    assert.equal(result.saved, readOnly ? null : "Saved");
    if (mcp) {
        assert.equal(result.read.value.content, "# Original\n");
        if (readOnly) assert.equal(result.write.error, "Unknown tool");
        else assert.equal(result.write.value.ok, true);
    } else {
        assert.match(result.read.error, /Unknown workspace operation/);
        assert.match(result.write.error, /Unknown workspace operation/);
    }
    assert.equal(result.mcpSaved, mcp && !readOnly ? "MCP saved" : null);
}

async function activatePane(page, pane) {
    await page
        .locator('select[data-workspace-pane][data-active="true"]:enabled')
        .waitFor({ state: "attached" });
    await pane.click({ position: { x: 20, y: 90 } });
    const id = await pane.getAttribute("data-pane-id");
    await page
        .locator(`select[data-workspace-pane=${JSON.stringify(id)}][data-active="true"]:enabled`)
        .waitFor({ state: "attached" });
}

async function selectWorkspace(page, value, pane) {
    const select = page.locator(
        pane === undefined
            ? 'select[data-workspace-pane][data-active="true"]'
            : `select[data-workspace-pane=${JSON.stringify(pane)}]`,
    );
    const id = await select.getAttribute("id");
    const input = page.locator(`[id=${JSON.stringify(`${id}-input`)}]`);
    if ((await input.getAttribute("aria-expanded")) !== "true") await input.click();
    await page
        .locator(
            `[id=${JSON.stringify(`${id}-picker`)}] button[data-value=${JSON.stringify(value)}]`,
        )
        .click();
}

export async function testUnavailableWorkspaceBranch(page, branch) {
    const select = page.locator('select[data-workspace-pane][data-active="true"]');
    const option = select.locator(`option[data-branch=${JSON.stringify(branch)}]`);
    await option.waitFor({ state: "attached" });
    assert.equal(await option.evaluate((element) => element.disabled), true);
    const value = await option.getAttribute("value");
    const reason = await option.getAttribute("data-unavailable");
    assert.ok(reason);
    const before = await select.inputValue();
    const draft = await page.locator("#cm .cm-content").textContent();
    const id = await select.getAttribute("id");
    const input = page.locator(`[id=${JSON.stringify(`${id}-input`)}]`);
    await input.click();
    const popup = page.locator(`[id=${JSON.stringify(`${id}-picker`)}]`);
    const rowSelector = `[id=${JSON.stringify(`${id}-picker`)}] button[data-value=${JSON.stringify(value)}]`;
    const row = page.locator(rowSelector);
    assert.equal(await row.getAttribute("aria-disabled"), "true");
    assert.equal(await row.getAttribute("aria-description"), reason);
    assert.equal(await row.getAttribute("title"), reason);
    assert.equal(await row.locator('svg[viewBox="0 0 20 20"]').count(), 1);
    assert.equal(
        await page.evaluate((selector) => {
            const element = document.querySelector(selector);
            const probe = document.createElement("span");
            probe.style.color = "light-dark(var(--c-danger), var(--doc-danger-2))";
            element.parentElement.append(probe);
            const matches = getComputedStyle(element).color === getComputedStyle(probe).color;
            probe.remove();
            return matches;
        }, rowSelector),
        true,
    );
    await row.hover();
    await row.click({ force: true });
    assert.equal(await select.inputValue(), before);
    assert.equal(await popup.evaluate((element) => element.matches(":popover-open")), true);
    const index = await page.evaluate((selector) => {
        const element = document.querySelector(selector);
        return [...element.parentElement.children].indexOf(element);
    }, rowSelector);
    await input.press("Home");
    for (let i = 0; i < index; i++) await input.press("ArrowDown");
    assert.equal(await input.getAttribute("aria-activedescendant"), await row.getAttribute("id"));
    await input.press("Enter");
    assert.equal(await select.inputValue(), before);
    assert.equal(await page.locator("#cm .cm-content").textContent(), draft);
    assert.equal(await popup.evaluate((element) => element.matches(":popover-open")), true);
    await input.press("Escape");
    return { branch, reason };
}

export async function testWorkspaceChooserTheme(page) {
    const original = await page.evaluate(() => ({
        editor: document.documentElement.getAttribute("data-editor-theme"),
        preview: document.documentElement.getAttribute("data-theme"),
        panes: [...document.querySelectorAll(".preview-pane")].map((pane) =>
            pane.getAttribute("data-theme"),
        ),
        scheme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
        workspace: document.querySelector('select[data-workspace-pane][data-active="true"]').value,
        draft: document.querySelector("#cm .cm-content").textContent,
    }));
    const results = [];
    try {
        for (const { editor, preview, os } of [
            { editor: "dark", preview: "light", os: "light" },
            { editor: "light", preview: "dark", os: "dark" },
            { editor: "auto", preview: "light", os: "dark" },
            { editor: "auto", preview: "dark", os: "light" },
        ]) {
            await page.emulateMedia({ colorScheme: os });
            await page.evaluate(
                ({ editor, preview }) => {
                    document.documentElement.dataset.editorTheme = editor;
                    document.documentElement.dataset.theme = preview;
                    for (const pane of document.querySelectorAll(".preview-pane"))
                        pane.dataset.theme = preview;
                },
                { editor, preview },
            );
            await page.locator("#phead #editor-open-workspace").click();
            const chooser = page.locator(".workspace-dialog");
            await chooser.waitFor();
            assert.equal(await chooser.count(), 1);
            await chooser.getByRole("tab", { name: "New", exact: true }).click();
            await chooser.getByRole("radio", { name: "Browser storage" }).check();
            const colors = await chooser.evaluate((dialog) => {
                const panel = document.getElementById("panel");
                const probe = document.createElement("span");
                panel.append(probe);
                const token = (name) => {
                    probe.style.color = `var(${name})`;
                    return getComputedStyle(probe).color;
                };
                const background = token("--c-bg1");
                const foreground = token("--c-fg");
                const line = token("--c-line");
                const scheme = getComputedStyle(panel).colorScheme;
                const style = getComputedStyle(dialog);
                const controls = [...dialog.querySelectorAll('button[name="cancel"]')];
                const submit = getComputedStyle(dialog.querySelector('button[type="submit"]'));
                const result = {
                    background: style.backgroundColor,
                    foreground: style.color,
                    scheme: style.colorScheme,
                    matchesPanel:
                        style.backgroundColor === background &&
                        style.color === foreground &&
                        style.colorScheme === scheme,
                    controlsMatch: controls.every((element) => {
                        const value = getComputedStyle(element);
                        return (
                            value.backgroundColor ===
                                (element.matches("select:focus-visible")
                                    ? token("--c-raised")
                                    : background) &&
                            value.color === foreground &&
                            value.borderTopColor === line &&
                            value.colorScheme === scheme
                        );
                    }),
                    submitMatches:
                        submit.backgroundColor === foreground &&
                        submit.color === background &&
                        submit.colorScheme === scheme,
                };
                probe.remove();
                return result;
            });
            assert.equal(colors.matchesPanel, true);
            assert.equal(colors.controlsMatch, true);
            assert.equal(colors.submitMatches, true);
            assert.equal(colors.scheme, editor === "auto" ? os : editor);
            await chooser.getByRole("button", { name: "Cancel", exact: true }).click();
            await chooser.waitFor({ state: "detached" });
            assert.equal(await page.locator(".workspace-dialog").count(), 0);
            assert.equal(
                await page.locator('select[data-workspace-pane][data-active="true"]').inputValue(),
                original.workspace,
            );
            assert.equal(await page.locator("#cm .cm-content").textContent(), original.draft);
            results.push({ editor, preview, os, ...colors });
        }
    } finally {
        await page.emulateMedia({ colorScheme: original.scheme });
        await page.evaluate((original) => {
            for (const [name, value] of [
                ["data-editor-theme", original.editor],
                ["data-theme", original.preview],
            ]) {
                if (value === null) document.documentElement.removeAttribute(name);
                else document.documentElement.setAttribute(name, value);
            }
            [...document.querySelectorAll(".preview-pane")].forEach((pane, index) => {
                const value = original.panes[index];
                if (value === null) pane.removeAttribute("data-theme");
                else pane.setAttribute("data-theme", value);
            });
        }, original);
    }
    return results;
}

// Run against `dooc editor --only client` using an isolated Playwright context.
export async function testBrowserWorkspace(page, url) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await page.locator("#editor-open-workspace:enabled").waitFor();
    for (const selector of ["#sidebar", ".preview-pane.active", "#panel", "#cm"])
        assert.equal(await page.locator(selector).isVisible(), true);
    assert.equal(await page.locator(".preview-content").innerText(), "");
    assert.equal(await page.locator("#cm").innerText(), "");
    assert.equal(await page.locator("#save").isDisabled(), true);
    assert.equal(await page.locator("dialog[open], #nav-groups a, #client-start").count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("dooc.browser.workspaces")), null);
    await page.locator("#editor-open-workspace").click();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.locator(".workspace-dialog").waitFor({ state: "detached" });
    assert.equal(
        await page
            .locator("#editor-open-workspace")
            .evaluate((button) => button === document.activeElement),
        true,
    );
    await page.locator("#editor-open-workspace").click();
    await page.getByRole("tab", { name: "New", exact: true }).click();
    await page.getByRole("radio", { name: "Browser storage" }).check();
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Create project", exact: true })
        .click();
    await page.waitForSelector("#cm .cm-content", { timeout: 90_000 });
    await page.waitForFunction(() => !document.querySelector("dialog[open]"));
    const manifest = await page.evaluate(async () => {
        const saved = JSON.parse(localStorage.getItem("dooc.browser.workspaces"))[0];
        const root = await (
            await (await navigator.storage.getDirectory()).getDirectoryHandle("dooc")
        ).getDirectoryHandle(saved.id);
        return (await (await root.getFileHandle("dooc.yaml")).getFile()).text();
    });
    assert.match(manifest, /^document:\n/);
    assert.match(manifest, /url: content\/welcome\.md/);
    await testWorkspaceChooserTheme(page);
    const editor = page.locator("#cm .cm-content");
    await editor.fill("# Browser saved\n\nDurable client-only edit.\n");
    await editor.press("Control+s");
    await page.waitForFunction(async () => {
        const saved = JSON.parse(localStorage.getItem("dooc.browser.workspaces"))[0];
        const root = await (
            await (await navigator.storage.getDirectory()).getDirectoryHandle("dooc")
        ).getDirectoryHandle(saved.id);
        const file = await (
            await (await root.getDirectoryHandle("content")).getFileHandle("welcome.md")
        ).getFile();
        return (await file.text()).includes("Durable client-only edit");
    });
    await page.waitForFunction(() => document.querySelector("#save")?.dataset.state === "saved");
    await page.reload();
    await page.locator("#editor-open-workspace").click();
    await page.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Open project", exact: true })
        .click();
    await page.waitForSelector("#cm .cm-content", { timeout: 90_000 });
    assert.match(await editor.innerText(), /Durable client-only edit/);
    await page.evaluate(async () => {
        const connection = window.__doocConnections.items.get(window.__doocConnections.active);
        let state = await connection.client.request("git", { action: "read" });
        for (const change of state.changes) {
            await connection.client.request("git", {
                action: "stage",
                path: change.path,
                version: state.version,
            });
            state = await connection.client.request("git", { action: "read" });
        }
        await connection.client.request("git", {
            action: "commit",
            message: "Initial browser commit",
            version: state.version,
        });
    });
    await toggleSplitView(page);
    await page.waitForFunction(() => document.querySelectorAll(".preview-pane").length === 2);
    const first = page.locator(".preview-pane").nth(0),
        second = page.locator(".preview-pane").nth(1);
    const firstPane = await first.getAttribute("data-pane-id");
    const secondPane = await second.getAttribute("data-pane-id");
    const leftSelector = page.locator(`select[data-workspace-pane=${JSON.stringify(firstPane)}]`);
    const rightSelector = page.locator(`select[data-workspace-pane=${JSON.stringify(secondPane)}]`);
    assert.equal(await page.locator(".workspace-select").count(), 2);
    assert.equal(await page.locator(".workspace-picker").count(), 2);
    await activatePane(page, first);
    await page.evaluate(() => {
        const toggle = document.getElementById("opt-autosave");
        if (toggle?.checked) toggle.click();
    });
    await editor.fill("# Unsaved left\n\nKeep branch main draft.\n");
    await activatePane(page, second);
    await page.waitForFunction(
        () => !document.querySelector("#cm .cm-content")?.textContent.includes("Unsaved left"),
    );
    await activatePane(page, first);
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content")?.textContent.includes("Unsaved left"),
    );
    const originalMain = await first.getAttribute("data-workspace");
    await rightSelector.locator('option[data-create="true"]').waitFor({ state: "attached" });
    const createBranch = await rightSelector
        .locator('option[data-create="true"]')
        .getAttribute("value");
    await second.evaluate((pane) => {
        document.documentElement.dataset.editorTheme = "light";
        pane.dataset.theme = "dark";
    });
    await selectWorkspace(page, createBranch, secondPane);
    const branchDialog = page.locator(".app-dialog[open]");
    const createButton = branchDialog.getByRole("button", { name: "Create branch", exact: true });
    const branchName = branchDialog.getByRole("textbox", { name: "New branch", exact: true });
    const field = await branchName.evaluate((input) => {
        const label = input.closest("label");
        const hint = document.getElementById(input.getAttribute("aria-describedby"));
        const style = getComputedStyle(input);
        return {
            scheme: style.colorScheme,
            focused: input === document.activeElement,
            fullWidth: input.offsetWidth === label.offsetWidth && input.offsetHeight >= 34,
            stacked:
                input.getBoundingClientRect().top > label.getBoundingClientRect().top &&
                hint.getBoundingClientRect().top > input.getBoundingClientRect().bottom,
            background: style.backgroundColor,
        };
    });
    assert.deepEqual(field, {
        scheme: "dark",
        focused: true,
        fullWidth: true,
        stacked: true,
        background: await second.evaluate((pane) => getComputedStyle(pane).backgroundColor),
    });
    assert.equal(await createButton.isDisabled(), true);
    await branchName.fill("   ");
    assert.equal(await createButton.isDisabled(), true);
    await branchDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await first.getAttribute("data-workspace"), originalMain);
    assert.equal(await second.getAttribute("data-workspace"), originalMain);
    assert.match(await editor.innerText(), /Unsaved left/);
    await selectWorkspace(page, createBranch, secondPane);
    await branchName.fill("cancelled-branch");
    await branchName.press("Escape");
    await branchDialog.waitFor({ state: "hidden" });
    assert.match(await editor.innerText(), /Unsaved left/);
    await selectWorkspace(page, createBranch, secondPane);
    await branchName.fill("feature");
    await branchName.press("Enter");
    await page.waitForFunction((pane) => {
        const select = document.querySelector(`select[data-workspace-pane="${pane}"]`);
        return (
            !select?.disabled &&
            select?.selectedOptions[0]?.textContent.includes("feature") &&
            select.dataset.active === "true"
        );
    }, secondPane);
    assert.equal(await first.getAttribute("data-workspace"), originalMain);
    assert.match(await editor.innerText(), /Durable client-only edit/);
    assert.doesNotMatch(await editor.innerText(), /Unsaved left/);
    await editor.fill("# Branch feature\n\nRight branch saved.\n");
    await page.locator("#save").click();
    await page.waitForFunction(() => document.querySelector("#save")?.dataset.state === "saved");
    await page.evaluate(async () => {
        const connection = window.__doocConnections.items.get(window.__doocConnections.active);
        const response = await connection.fetch("/api/textfile", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                action: "save",
                file: "added.txt",
                content: "New branch file\n",
                base: null,
            }),
        });
        if (!response.ok) throw new Error(await response.text());
    });
    await page.waitForFunction(
        () =>
            document.querySelector('select[data-workspace-pane][data-active="true"]')?.dataset
                .change === "added",
    );
    await activatePane(page, first);
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content")?.textContent.includes("Unsaved left"),
    );
    const selector = page.locator('select[data-workspace-pane][data-active="true"]');
    const pickerInput = page.locator('input.workspace-picker-input[data-active="true"]');
    assert.equal(await selector.count(), 1);
    assert.equal(await selector.isVisible(), false);
    assert.equal(await pickerInput.evaluate((input) => input.readOnly), true);
    assert.equal(await page.locator("#phead #editor-open-workspace").count(), 1);
    assert.equal(await page.locator(".pane-actions select").count(), 0);
    assert.equal(
        await first
            .locator(".pane-actions")
            .evaluate((element) => getComputedStyle(element).borderBottomWidth),
        "0px",
    );
    assert.equal(await selector.locator("option:checked").innerText(), "main");
    assert.equal(await leftSelector.locator("option:checked").innerText(), "main");
    assert.equal(await rightSelector.locator("option:checked").innerText(), "feature");
    assert.match(
        await page
            .locator(
                `input.workspace-picker-input[data-workspace-pane=${JSON.stringify(secondPane)}]`,
            )
            .getAttribute("title"),
        /feature/,
    );
    const originalLabel = await pickerInput.getAttribute("title");
    const longLabel = `feature/${"long-branch-name-".repeat(6)}`;
    await page.evaluate((label) => {
        const state = window.__doocConnections;
        state.items.get(state.active).label = label;
        document.dispatchEvent(
            new CustomEvent("dooc:select-workspace", {
                detail: { id: state.active, from: "not-current" },
            }),
        );
    }, longLabel);
    // A name too long for the header is shortened, by the browser where it sizes the field.
    await page.waitForFunction(() => {
        const input = document.querySelector('input.workspace-picker-input[data-active="true"]');
        return input?.value.endsWith("...") || input?.scrollWidth > input?.clientWidth;
    });
    assert.equal(await pickerInput.getAttribute("title"), longLabel);
    assert.equal(await selector.locator("option:checked").innerText(), longLabel);
    for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 });
        const header = await pickerInput.evaluate((input) => {
            const root = input.closest("#phead");
            const select = root.querySelector('select[data-workspace-pane][data-active="true"]');
            const open = root.querySelector("#editor-open-workspace").getBoundingClientRect();
            const gear = root.querySelector("#gear > button").getBoundingClientRect();
            const saved = document.getElementById("save").getBoundingClientRect();
            const rect = root.querySelector("#editor-header-workspace").getBoundingClientRect();
            const bounds = root.getBoundingClientRect();
            const style = getComputedStyle(input);
            const arrow = getComputedStyle(input.closest(".workspace-select"), "::after");
            const color = document.createElement("span");
            color.style.color = `var(${({ added: "--c-ok", modified: "--c-accent", deleted: "--c-danger" })[select.dataset.change] ?? "--c-fg"})`;
            root.append(color);
            const expectedColor = getComputedStyle(color).color;
            color.remove();
            return {
                height: bounds.height,
                overflow: root.scrollWidth > root.clientWidth,
                sameRow: Math.abs(rect.top + rect.height / 2 - saved.top - saved.height / 2) < 1,
                ordered: open.right <= rect.left + 1 && rect.right <= saved.left + 1,
                left: open.left - bounds.left,
                right: bounds.right - gear.right,
                center: Math.abs(rect.left + rect.width / 2 - bounds.left - bounds.width / 2),
                statusColor: style.color === expectedColor,
                underlined: style.textDecorationLine.includes("underline"),
                inactivePlain: [
                    ...root.querySelectorAll('input.workspace-picker-input[data-active="false"]'),
                ].every(
                    (other) => !getComputedStyle(other).textDecorationLine.includes("underline"),
                ),
                borderless: style.borderWidth === "0px",
                transparent: style.backgroundColor === "rgba(0, 0, 0, 0)",
                arrowless: arrow.display === "none" || ["none", "normal"].includes(arrow.content),
            };
        });
        assert.equal(
            header.height,
            width <= 820 ? 52 : 36,
            "The mobile header includes its drag grip",
        );
        assert.equal(header.overflow, false);
        assert.equal(header.sameRow, true);
        assert.equal(header.ordered, true);
        assert.ok(header.left >= 0 && header.left <= 12);
        assert.ok(header.right >= 0 && header.right <= 12);
        if (width === 1440) assert.ok(header.center <= 2);
        assert.equal(header.statusColor, true);
        assert.equal(header.underlined, true);
        assert.equal(header.inactivePlain, true);
        assert.equal(header.borderless, true);
        assert.equal(header.transparent, true);
        assert.equal(header.arrowless, true);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await pickerInput.hover();
    assert.equal(
        await pickerInput.evaluate((input) => getComputedStyle(input).backgroundColor),
        "rgba(0, 0, 0, 0)",
    );
    const originalTheme = await page.locator("html").getAttribute("data-editor-theme");
    const popupColors = [];
    for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => {
            document.documentElement.dataset.editorTheme = value;
        }, theme);
        await pickerInput.click();
        await pickerInput.press("ArrowDown");
        const popup = await pickerInput.evaluate((input) => {
            const select = input.closest(".workspace-select").querySelector("select");
            const picker = document.getElementById(`${select.id}-picker`);
            const probe = document.createElement("span");
            input.closest("#phead").append(probe);
            const color = (name) => {
                probe.style.color = `var(${name})`;
                return getComputedStyle(probe).color;
            };
            const style = getComputedStyle(picker);
            const focused = getComputedStyle(input);
            const accent = color("--c-accent");
            const items = [...picker.querySelectorAll('button[role="option"]')];
            const result = {
                open: picker.matches(":popover-open"),
                background: style.backgroundColor,
                themed:
                    style.backgroundColor === color("--c-surface") &&
                    style.color === color("--c-fg"),
                noOrangeRing:
                    (focused.outlineStyle === "none" ||
                        focused.outlineWidth === "0px" ||
                        focused.outlineColor !== accent) &&
                    !focused.boxShadow.includes(accent),
                transparentInput: focused.backgroundColor === "rgba(0, 0, 0, 0)",
                options: [...select.options]
                    .filter((option) => !option.disabled)
                    .every((option) => {
                        if (option.dataset.create || option.dataset.delete) {
                            const action = picker.querySelector(
                                option.dataset.create ? ".workspace-create" : ".workspace-delete",
                            );
                            return (
                                action?.dataset.value === option.value &&
                                action.title === option.text
                            );
                        }
                        const item = items.find((button) => button.dataset.value === option.value);
                        const change = option.dataset.change ?? "";
                        return (
                            item &&
                            item.textContent === option.text &&
                            item.title === option.text &&
                            (item.dataset.change ?? "") === change &&
                            item.getAttribute("aria-selected") === String(option.selected) &&
                            getComputedStyle(item).color ===
                                color(
                                    {
                                        added: "--c-ok",
                                        modified: "--c-accent",
                                        deleted: "--c-danger",
                                    }[change] ?? "--c-fg",
                                ) &&
                            getComputedStyle(item).textDecorationLine.includes("underline") ===
                                option.selected
                        );
                    }),
            };
            probe.remove();
            return result;
        });
        assert.equal(popup.open, true);
        assert.equal(popup.themed, true);
        assert.equal(popup.noOrangeRing, true);
        assert.equal(popup.transparentInput, true);
        assert.equal(popup.options, true);
        popupColors.push(popup.background);
        await pickerInput.press("Escape");
    }
    assert.notEqual(popupColors[0], popupColors[1]);
    await page.evaluate((theme) => {
        if (theme === null) document.documentElement.removeAttribute("data-editor-theme");
        else document.documentElement.dataset.editorTheme = theme;
    }, originalTheme);
    await page.evaluate((label) => {
        const state = window.__doocConnections;
        state.items.get(state.active).label = label;
        document.dispatchEvent(
            new CustomEvent("dooc:select-workspace", {
                detail: { id: state.active, from: "not-current" },
            }),
        );
    }, originalLabel);
    const mainId = await first.getAttribute("data-workspace");
    const featureId = await second.getAttribute("data-workspace");
    assert.notEqual(mainId, featureId);
    await page.waitForFunction(
        (id) =>
            [
                ...document.querySelector('select[data-workspace-pane][data-active="true"]')
                    .options,
            ].find((option) => option.value === id)?.dataset.change === "added",
        featureId,
    );
    assert.equal(await selector.locator('option[data-change="added"]').count(), 1);
    await activatePane(page, second);
    await page.waitForFunction(
        (pane) =>
            document.querySelector('select[data-workspace-pane][data-active="true"]')?.dataset
                .workspacePane === pane,
        secondPane,
    );
    const leftFeature = await leftSelector
        .locator(`option[value=${JSON.stringify(featureId)}]`)
        .getAttribute("value");
    await selectWorkspace(page, leftFeature, firstPane);
    await page.waitForFunction(
        ({ pane, workspace }) => {
            const selected = document.querySelector(
                'select[data-workspace-pane][data-active="true"]',
            );
            return (
                selected?.dataset.workspacePane === pane &&
                selected.value === workspace &&
                document
                    .querySelector("#cm .cm-content")
                    ?.textContent.includes("Right branch saved")
            );
        },
        { pane: firstPane, workspace: featureId },
    );
    assert.equal(await first.getAttribute("data-workspace"), featureId);
    assert.equal(await second.getAttribute("data-workspace"), featureId);
    assert.equal(await selector.getAttribute("data-workspace-pane"), firstPane);
    await activatePane(page, second);
    await page.waitForFunction(
        (pane) =>
            document.querySelector('select[data-workspace-pane][data-active="true"]')?.dataset
                .workspacePane === pane,
        secondPane,
    );
    await selectWorkspace(page, mainId, firstPane);
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content")?.textContent.includes("Unsaved left"),
    );
    assert.equal(await first.getAttribute("data-workspace"), mainId);
    assert.equal(await second.getAttribute("data-workspace"), featureId);
    assert.equal(await rightSelector.inputValue(), featureId);
    assert.match(await selector.locator("option:checked").innerText(), /main/);
    const disk = await page.evaluate(async () => {
        const rows = JSON.parse(localStorage.getItem("dooc.browser.workspaces"));
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("dooc");
        const results = {};
        for (const row of rows) {
            const directory = await root.getDirectoryHandle(row.id);
            const file = await (
                await (await directory.getDirectoryHandle("content")).getFileHandle("welcome.md")
            ).getFile();
            results[row.branch] = await file.text();
        }
        return results;
    });
    assert.match(disk.main, /Durable client-only edit/);
    assert.doesNotMatch(disk.main, /Right branch saved|Unsaved left/);
    assert.match(disk.feature, /Right branch saved/);
    const branches = await page.evaluate(() =>
        [...window.__doocConnections.items.values()].map(({ family, branch }) =>
            JSON.stringify([family, branch]),
        ),
    );
    assert.equal(new Set(branches).size, branches.length);
    assert.equal(branches.length, 2);
    const survivingInput = await pickerInput.getAttribute("id");
    const removedSelect = await rightSelector.getAttribute("id");
    await toggleSplitView(page);
    await page.waitForFunction(() => document.querySelectorAll(".preview-pane").length === 1);
    assert.equal(await page.locator(".workspace-select").count(), 1);
    assert.equal(await page.locator(".workspace-picker").count(), 1);
    assert.equal(await pickerInput.getAttribute("id"), survivingInput);
    assert.equal(await selector.getAttribute("data-workspace-pane"), firstPane);
    assert.equal(
        await page.locator(`[id=${JSON.stringify(`${removedSelect}-picker`)}]`).count(),
        0,
    );
    assert.match(await editor.innerText(), /Unsaved left/);
    page.once("dialog", (dialog) => dialog.accept());
    await page.reload();
    await page.locator("#editor-open-workspace").click();
    await page.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Open project", exact: true })
        .click();
    await page.waitForSelector("#cm .cm-content", { timeout: 90_000 });
    await page.waitForFunction(
        () =>
            !!document.querySelector(
                'select[data-workspace-pane][data-active="true"] option[data-branch="feature"]',
            ),
    );
    const savedFeature = await selector
        .locator('option[data-branch="feature"]')
        .getAttribute("value");
    await page.evaluate(() => {
        const connection = window.__doocConnections.items.get(window.__doocConnections.active);
        const open = connection.openBranch.bind(connection);
        connection.openBranch = async (...args) => {
            await new Promise((resolve) => {
                window.__releaseBranch = resolve;
            });
            return open(...args);
        };
    });
    await selectWorkspace(page, savedFeature);
    await page.waitForFunction(
        () => document.querySelector('select[data-workspace-pane][data-active="true"]')?.disabled,
    );
    assert.equal(await pickerInput.getAttribute("aria-disabled"), "true");
    assert.equal(await selector.inputValue(), mainId);
    await page.evaluate(() => window.__releaseBranch());
    await page.waitForFunction(
        () =>
            !document.querySelector('select[data-workspace-pane][data-active="true"]')?.disabled &&
            document.querySelector("#cm .cm-content")?.textContent.includes("Right branch saved"),
    );
    assert.deepEqual(errors, []);
    return { disk, errors };
}

export async function testSocketWorkspace(page, url) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(url);
    await page.waitForSelector("#cm .cm-content", { timeout: 30_000 });
    await page.evaluate(() => {
        const toggle = document.getElementById("opt-autosave");
        if (toggle.checked) toggle.click();
    });
    await toggleSplitView(page);
    const first = page.locator(".preview-pane").nth(0),
        second = page.locator(".preview-pane").nth(1);
    const activate = async (pane) => {
        await page.waitForFunction(
            () =>
                !document.querySelector('select[data-workspace-pane][data-active="true"]').disabled,
        );
        await pane.click({ position: { x: 20, y: 120 } });
        await page.waitForFunction(
            (id) => {
                const selected = document.querySelector(
                    'select[data-workspace-pane][data-active="true"]',
                );
                return selected?.dataset.workspacePane === id && !selected.disabled;
            },
            await pane.getAttribute("data-pane-id"),
        );
    };
    await activate(first);
    await page.locator("#cm .cm-content").fill("# Left Node draft\n\nKeep this draft.\n");
    await activate(second);
    await page.waitForFunction(
        () => !document.querySelector("#cm .cm-content")?.textContent.includes("Left Node draft"),
    );
    const selector = page.locator('select[data-workspace-pane][data-active="true"]');
    const mainId = await selector.inputValue();
    const mainText = await page.locator("#cm .cm-content").innerText();
    await page.locator('input.workspace-picker-input[data-active="true"]').click();
    await page.waitForFunction(
        () =>
            !!document.querySelector(
                'select[data-workspace-pane][data-active="true"] option[data-branch="feature"]',
            ),
    );
    const featureOption = await selector
        .locator('option[data-branch="feature"]')
        .getAttribute("value");
    await selectWorkspace(page, featureOption);
    await page.waitForFunction((id) => {
        const select = document.querySelector('select[data-workspace-pane][data-active="true"]');
        return (
            !select?.disabled &&
            document.querySelector(".preview-pane.active")?.dataset.workspace !== id
        );
    }, mainId);
    await page
        .locator("#cm .cm-content")
        .fill("# Node right saved\n\nOnly feature receives this edit.\n");
    await page.locator("#save").click();
    await page.waitForFunction(() => document.querySelector("#save")?.dataset.state === "saved");
    const featureId = await selector.inputValue();
    await selectWorkspace(page, mainId);
    await page.waitForFunction(
        (id) => document.querySelector(".preview-pane.active")?.dataset.workspace === id,
        mainId,
    );
    await page.waitForFunction(
        (text) => document.querySelector("#cm .cm-content")?.innerText === text,
        mainText,
    );
    await selectWorkspace(page, featureId);
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content")?.textContent.includes("Only feature receives"),
    );
    assert.equal(await selector.locator(`option[value="${mainId}"]`).count(), 1);
    await activate(first);
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content")?.textContent.includes("Left Node draft"),
    );
    assert.match(await page.locator(".workspace-location").innerText(), /main/);
    await activate(second);
    await page.waitForFunction(() =>
        document.querySelector(".workspace-location")?.textContent.includes("feature"),
    );
    await page.getByRole("link", { name: "Git", exact: true }).click();
    await page.waitForSelector('.preview-pane.active [aria-label="Git views"]');
    assert.equal(
        await page.locator('.preview-pane.active a[data-git-view="pull-requests"]').count(),
        1,
    );
}
