import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function testWorkspaceFolder(page, url, project) {
    mkdirSync(join(project, "manual"), { recursive: true });
    writeFileSync(join(project, "dooc.yaml"), "document: { title: Root, url: root.md }\n");
    writeFileSync(join(project, "root.md"), "# Root document\n");
    writeFileSync(
        join(project, "manual/guide.dooc.yaml"),
        "document: { title: Guide, url: guide.md }\n",
    );
    writeFileSync(join(project, "manual/guide.md"), "# Nested document\n");
    const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "pipe" });
    git("init", "-b", "main");
    git("add", ".");
    git(
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "-c",
        "commit.gpgSign=false",
        "commit",
        "-m",
        "Documents",
    );

    // Serve the fixture to the browser Git client without contacting a remote repository.
    let advertisements = 0;
    await page.context().route("https://git.example.test/docs.git/**", async (route) => {
        const request = route.request();
        const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
        if (request.method() === "OPTIONS") return route.fulfill({ headers });
        if (request.method() === "GET") {
            advertisements++;
            return route.fulfill({
                headers,
                contentType: "application/x-git-upload-pack-advertisement",
                body: Buffer.concat([
                    Buffer.from("001e# service=git-upload-pack\n0000"),
                    git("upload-pack", "--stateless-rpc", "--advertise-refs", "."),
                ]),
            });
        }
        return route.fulfill({
            headers,
            contentType: "application/x-git-upload-pack-result",
            body: execFileSync("git", ["upload-pack", "--stateless-rpc", project], {
                input: request.postDataBuffer(),
            }),
        });
    });
    await page.goto(url);
    await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const destination = await root.getDirectoryHandle("picked", { create: true });
        window.showDirectoryPicker = async (options) => {
            if (options.mode !== "readwrite") throw new Error("Expected writable folder access");
            return destination;
        };
    });
    const opener = page.getByRole("button", { name: "Open workspace", exact: true });
    const chooser = page.getByRole("dialog", { name: "Open a workspace" });
    const button = (name) => chooser.getByRole("button", { name, exact: true });
    const tab = (name) => chooser.getByRole("tab", { name, exact: true });
    const document = chooser.getByLabel("Choose a document");
    await opener.click();
    assert.equal(await tab("Folder").getAttribute("aria-selected"), "true");
    assert.equal(await chooser.getByRole("textbox").count(), 0);
    await button("Choose folder").click();
    await chooser.getByRole("status").filter({ hasText: "No document found" }).waitFor();
    await tab("Folder").press("ArrowRight");
    assert.equal(await tab("Clone repository").getAttribute("aria-selected"), "true");
    assert.equal(await chooser.getByLabel("Save in").inputValue(), "device");
    const clone = async () => {
        await chooser.getByLabel("Repository URL").fill("https://git.example.test/docs.git");
        await button("Clone into folder").click();
        await document.waitFor();
        assert.deepEqual(await document.locator("option").allTextContents(), [
            "dooc.yaml",
            "manual/guide.dooc.yaml",
        ]);
    };
    await clone();
    await button("Cancel").click();
    await chooser.waitFor({ state: "detached" });
    assert.equal(
        await page.evaluate(async () => {
            const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("picked");
            return (await dir.keys().next()).done;
        }),
        true,
    );

    await opener.click();
    await tab("Clone repository").click();
    await clone();
    const transfers = advertisements;
    await document.selectOption("manual/guide.dooc.yaml");
    await button("Open document").click();
    const editor = page.locator("#cm .cm-content");
    await editor.filter({ hasText: "Nested document" }).waitFor();
    assert.equal(advertisements, transfers);
    await editor.fill("# Saved to the picked folder\n");
    await page.locator("#save").click();
    await page.waitForFunction(async () => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("picked");
        const manual = await dir.getDirectoryHandle("manual");
        const file = await (await manual.getFileHandle("guide.md")).getFile();
        return (await file.text()).includes("Saved to the picked folder");
    });
    assert.equal(await page.evaluate(() => localStorage.getItem("dooc.browser.workspaces")), null);

    await opener.click();
    await tab("New workspace").click();
    await button("Create in folder").click();
    await chooser.getByRole("status").filter({ hasText: "Choose an empty folder" }).waitFor();
    await tab("Folder").click();
    await page.evaluate(async () => {
        const picked = await (await navigator.storage.getDirectory()).getDirectoryHandle("picked");
        const manual = await picked.getDirectoryHandle("manual");
        const internal = await manual.getDirectoryHandle(".dooc", { create: true });
        await internal.getFileHandle("internal.dooc.yaml", { create: true });
        window.showDirectoryPicker = async () => manual;
    });
    // The current dialog already holds the picker it opened with.
    await button("Cancel").click();
    await opener.click();
    await button("Choose folder").click();
    await chooser.waitFor({ state: "detached" });
    await editor.filter({ hasText: "Saved to the picked folder" }).waitFor();
}
