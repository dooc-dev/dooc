import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startEditorCollabServer } from "../../dist/server/editor-collab-server.js";

const dialogFor = async (page) => {
    const gear = page.getByRole("button", { name: "View settings" });
    if ((await gear.getAttribute("aria-expanded")) !== "true") await gear.click();
    await page.getByRole("button", { name: "Editor presence" }).click();
    return page.getByRole("dialog", { name: "Editor presence" });
};

export async function testWebPresence(page, url) {
    const token = "test-web-presence";
    const relay = await startEditorCollabServer({ token, origins: [new URL(url).origin], port: 0 });
    const endpoint = `ws://127.0.0.1:${relay.server.address().port}/presence`;
    const connections = [];
    page.on("websocket", (socket) => {
        if (socket.url() === endpoint) connections.push(socket);
    });
    try {
        await page.addInitScript((url) => {
            window.presenceWorkspaces = [];
            window.doocEditorCollab = ({ id }) => {
                window.presenceWorkspaces.push(id);
                return window.presenceWorkspaces.length === 1 ? { url, name: "Mina" } : undefined;
            };
        }, endpoint);
        await page.goto(url);
        const create = async () => {
            await page.locator("#editor-open-workspace:enabled").click();
            const chooser = page.getByRole("dialog", { name: "Open project" });
            await chooser.getByRole("tab", { name: "New" }).click();
            await chooser.getByRole("radio", { name: "Browser storage" }).check();
            await chooser.getByRole("button", { name: "Create project" }).click();
            await chooser.waitFor({ state: "detached" });
        };
        await create();
        // The chooser closes before the first editor mounts its settings and presence controls.
        await page.waitForFunction(() => window.presenceWorkspaces.length > 0);
        let dialog = await dialogFor(page);
        assert.equal(await dialog.getByLabel("Presence server URL").inputValue(), endpoint);
        assert.equal(await dialog.getByLabel("Your name").inputValue(), "Mina");
        assert.equal(connections.length, 0);
        await dialog.getByLabel("Access token").fill(token);
        await dialog.getByRole("button", { name: "Connect", exact: true }).click();
        await page
            .locator("#editor-presence-status")
            .filter({ hasText: "No other editors" })
            .waitFor();
        const closed = connections[0].waitForEvent("close");
        await create();
        assert.deepEqual(
            await page.evaluate(() =>
                JSON.parse(localStorage.getItem("dooc.browser.workspaces")).map(
                    (item) => item.name,
                ),
            ),
            ["My documents", "My documents 2"],
        );
        await closed;
        await page.waitForFunction(() => new Set(window.presenceWorkspaces).size === 2);
        assert.equal(await page.locator("#editor-presence-status").isHidden(), true);
        dialog = await dialogFor(page);
        assert.equal(await dialog.getByLabel("Access token").inputValue(), "");
        assert.equal(await dialog.getByLabel("Your name").inputValue(), "");
        assert.equal(
            await dialog.getByLabel("Presence server URL").inputValue(),
            "ws://localhost:3001/presence",
        );
        assert.equal(connections.length, 1);
    } finally {
        await relay.close();
    }
}

export async function testEditorPresence(page, root, start, open) {
    const project = (folder) => {
        const dir = join(root, folder);
        mkdirSync(dir);
        writeFileSync(
            join(dir, "dooc.yaml"),
            "document:\n  title: Home\n  url: home.md\n  children:\n    - document: {title: Guide, url: guide.md}\n",
        );
        writeFileSync(join(dir, "home.md"), "# Home\n\nOriginal body.\n");
        writeFileSync(join(dir, "guide.md"), "# Guide\n");
        return dir;
    };
    const first = project("presence-local");
    const second = project("presence-hosted-copy");
    const preset = "wss://presence.example/presence/handbook";
    const local = await start("editor", "node", first, ["--collab-url", preset]);
    const hosted = await start("editor", "node", second);
    const token = "test-editor-presence-credential";
    const origins = [new URL(local).origin, new URL(hosted).origin];
    let relay = await startEditorCollabServer({ token, origins, port: 0 });
    const port = relay.server.address().port;
    const endpoint = `ws://127.0.0.1:${port}/presence/handbook`;
    const peer = await page.context().newPage();
    const participant = (editor, text) =>
        editor.locator("#editor-presence-status").filter({ hasText: text }).waitFor();
    const frames = [];
    page.on("websocket", (socket) => {
        if (socket.url() === endpoint)
            socket.on("framesent", ({ payload }) => frames.push(JSON.parse(payload.toString())));
    });
    try {
        await peer.addInitScript(
            ({ url, token }) => {
                window.doocEditorCollab = async ({ id }) =>
                    id ? { url, token, name: "Mina" } : undefined;
            },
            { url: endpoint, token },
        );
        await open(peer, hosted);
        await participant(peer, "No other editors");
        await open(page, local);
        assert.equal(await page.locator("#editor-presence-status").isHidden(), true);
        assert.equal(frames.length, 0);
        let dialog = await dialogFor(page);
        assert.equal(await dialog.getByLabel("Presence server URL").inputValue(), preset);
        await dialog.getByLabel("Presence server URL").fill(endpoint);
        await dialog.getByLabel("Your name").fill("Aya");
        await dialog.getByLabel("Access token").fill("incorrect");
        await dialog.getByRole("button", { name: "Connect", exact: true }).click();
        await participant(page, "authentication failed");
        await participant(peer, "No other editors");
        dialog = await dialogFor(page);
        await dialog.getByLabel("Access token").fill(token);
        await dialog.getByRole("button", { name: "Connect", exact: true }).click();
        await participant(page, "Mina is viewing");
        await participant(peer, "Aya is viewing");

        const source = page.locator("#cm .cm-content");
        await source.click();
        await page.keyboard.press("Control+End");
        await page.keyboard.insertText(" Local draft.");
        await participant(peer, "Aya is editing");
        assert.equal(
            (await peer.locator("#cm .cm-content").innerText()).includes("Local draft."),
            false,
        );
        await peer.locator("#nav-docs a").filter({ hasText: "Guide" }).first().click();
        await participant(page, "No other editors");
        await peer.locator("#site-title").click();
        await participant(page, "Mina is viewing");
        await relay.close();
        relay = undefined;
        await participant(page, "Reconnecting");
        await source.click();
        await page.keyboard.insertText(" Saved offline.");
        await page.keyboard.press("Control+s");
        await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
        assert.match(readFileSync(join(first, "home.md"), "utf8"), /Saved offline/);
        assert.doesNotMatch(readFileSync(join(second, "home.md"), "utf8"), /Saved offline/);
        relay = await startEditorCollabServer({ token, origins, port });
        await participant(page, "Mina is viewing");
        await participant(peer, "Aya is viewing");

        for (const frame of frames.filter((frame) => frame.type !== "auth")) {
            assert.deepEqual(Object.keys(frame).sort(), ["document", "name", "status"]);
            assert.match(frame.document, /^[a-f0-9]{64}$/);
        }
        assert.ok(frames.some((frame) => frame.status === "editing"));
        await page.reload();
        await page.locator("#cm .cm-content").waitFor();
        await participant(peer, "No other editors");
        assert.equal(await page.locator("#editor-presence-status").isHidden(), true);
        dialog = await dialogFor(page);
        assert.equal(await dialog.getByLabel("Access token").inputValue(), "");
        assert.equal(await dialog.getByLabel("Your name").inputValue(), "");
        assert.equal(await dialog.getByLabel("Presence server URL").inputValue(), preset);
        await peer.reload();
        await participant(peer, "No other editors");
        const hostedDialog = await dialogFor(peer);
        await hostedDialog.getByRole("button", { name: "Leave room" }).click();
        assert.equal(await peer.locator("#editor-presence-status").isHidden(), true);
    } finally {
        await peer.close();
        await relay?.close();
    }
}
