import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { parse } from "yaml";

const pick = async (page, trigger, name, source, label = "Import") => {
    await trigger.click();
    await page.getByRole("menuitem", { name: "Markdown", exact: true }).click();
    const pending = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: label }).click();
    const picker = await pending;
    assert.equal(picker.isMultiple(), false);
    await picker.setFiles({ name, mimeType: "text/markdown", buffer: Buffer.from(source) });
};

export async function testSidebarMarkdown(page, root, start, open) {
    const dir = join(root, "sidebar-markdown");
    mkdirSync(dir);
    const manifest = join(dir, "dooc.yaml");
    writeFileSync(
        manifest,
        [
            "system: { files: { upload_directory: inbox } }",
            "document:",
            "  title: Home",
            "  url: home.md",
            "  children:",
            "    - document: { title: Parent, url: parent.md }",
            "    - document: { title: Tail, url: tail.md }",
        ].join("\n"),
    );
    for (const file of ["home", "parent", "tail"])
        writeFileSync(join(dir, `${file}.md`), "Put links here.\n");
    writeFileSync(join(dir, "project-note.md"), "Project file");
    mkdirSync(join(dir, "archive"));
    for (const file of ["shared.md", "archive/shared.md"])
        writeFileSync(join(dir, file), "Shared source");
    await open(page, await start("editor", "node", dir));
    const rootAdd = page.locator("#nav-docs .nav-create");
    const row = (name) =>
        page.locator("#nav-docs").getByRole("link", { name, exact: true }).locator("..");
    const review = page.getByRole("dialog", { name: "Add files" });
    const confirm = () => review.getByRole("button", { name: "Add files" }).click();
    const children = () =>
        parse(readFileSync(manifest, "utf8")).document.children.map(({ document }) => document);
    const source = "# Imported title\r\n\r\nOriginal bytes.\r\n";
    await pick(page, rootAdd, "notes.MARKDOWN", source);
    assert.equal(await review.getByLabel("Destination folder").inputValue(), "inbox");
    await review.getByRole("button", { name: "Cancel" }).click();
    assert.equal(existsSync(join(dir, "inbox")), false);
    await row("Parent").hover();
    await pick(
        page,
        row("Parent").getByRole("button", { name: "Add doc" }),
        "notes.MARKDOWN",
        source,
    );
    await confirm();
    await page.waitForURL((url) => url.pathname.endsWith("/parent/notes"));
    assert.equal(readFileSync(join(dir, "inbox/notes.md"), "utf8"), source);
    assert.equal(children()[0].children[0].document.url, "inbox/notes.md");
    await page.locator("#site-title").click();
    await pick(page, rootAdd, "notes.MARKDOWN", source);
    await page.waitForURL((url) => url.pathname.endsWith("/parent/notes"));
    assert.equal(children().length, 2);
    assert.equal(children()[0].children.length, 1);

    const drop = (target, files, zone, finish = "drop") =>
        target.evaluate(
            (element, { files, zone, finish }) => {
                const transfer = new DataTransfer();
                for (const [name, body] of files)
                    transfer.items.add(new File([body], name, { type: "text/markdown" }));
                const bounds = element.getBoundingClientRect();
                const init = {
                    bubbles: true,
                    cancelable: true,
                    dataTransfer: transfer,
                    clientX: bounds.left + bounds.width / 2,
                    clientY:
                        bounds.top +
                        bounds.height * ({ before: 0.1, after: 0.9, into: 0.5 }[zone] ?? 0.5),
                };
                if (!zone) {
                    const range = document.createRange();
                    range.setStart(element.firstChild, 4);
                    range.collapse(true);
                    init.clientX = range.getBoundingClientRect().left;
                }
                element.dispatchEvent(new DragEvent("dragover", init));
                if (!zone) {
                    element.dispatchEvent(new DragEvent("drop", init));
                    return;
                }
                const item = element.parentElement;
                const list =
                    zone === "into" ? item.querySelector(":scope > .nav-list") : item.parentElement;
                const previews = [...list.querySelectorAll(":scope > .nav-drop-preview")];
                if (
                    previews.length !== files.length ||
                    previews.some(
                        (entry, index) =>
                            entry.textContent !==
                                files[index][0].replace(/\.(md|markdown)$/i, "") ||
                            entry.getBoundingClientRect().height !== bounds.height ||
                            getComputedStyle(entry).visibility !== "visible",
                    )
                )
                    throw new Error("Expected one visible, page-sized preview per Markdown file");
                if (
                    zone === "before" &&
                    (previews.at(-1).nextElementSibling !== item ||
                        element.getBoundingClientRect().top <
                            bounds.top + bounds.height * files.length - 1)
                )
                    throw new Error("Preview did not make space before the hovered page");
                if (zone === "after" && previews[0].previousElementSibling !== item)
                    throw new Error("Preview did not follow the hovered page");
                if (
                    zone === "into" &&
                    (previews.at(-1).nextElementSibling ||
                        previews[0].querySelector(".nav-doc-icon").getBoundingClientRect().left <=
                            element.querySelector(".nav-doc-icon").getBoundingClientRect().left)
                )
                    throw new Error("Preview did not appear at the end of the indented child list");
                const underPointer = () => document.elementFromPoint(init.clientX, init.clientY);
                if (zone === "before" && !underPointer().closest(".nav-drop-preview"))
                    throw new Error("The inserted row should now be under the pointer");
                underPointer().dispatchEvent(new DragEvent("dragover", init));
                if (previews.some((entry) => entry.parentElement !== list))
                    throw new Error("A stationary pointer moved or replaced the preview");
                if (finish === "drop") underPointer().dispatchEvent(new DragEvent("drop", init));
                else if (finish === "cancel") {
                    const plus = document.querySelector("#nav-docs > .nav-placeholder");
                    const box = plus.getBoundingClientRect();
                    plus.firstElementChild.dispatchEvent(
                        new DragEvent("dragover", {
                            ...init,
                            clientX: box.left + 12,
                            clientY: box.top + box.height / 2,
                        }),
                    );
                    if (previews.at(-1).nextElementSibling !== plus)
                        throw new Error(
                            "Moving to the root add row should move the same preview before it",
                        );
                    document.dispatchEvent(
                        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
                    );
                } else {
                    const editor = document.querySelector("#cm .cm-content");
                    underPointer().dispatchEvent(
                        new DragEvent("dragleave", { ...init, relatedTarget: editor }),
                    );
                }
                if (document.querySelector(".nav-drop-preview"))
                    throw new Error("Transient rows remained after leaving, canceling or dropping");
            },
            { files, zone, finish },
        );
    const initial = readFileSync(manifest, "utf8");
    const scratch = [["scratch.md", "Preview only"]];
    await drop(row("Tail"), scratch, "into", "cancel");
    await drop(row("Tail"), scratch, "before", "leave");
    assert.equal(
        await row("Tail")
            .locator("..")
            .locator(":scope > .nav-tree")
            .evaluate((list) => list.inert),
        true,
    );
    assert.equal(readFileSync(manifest, "utf8"), initial);
    assert.equal(existsSync(join(dir, "inbox/scratch.md")), false);
    const first = ["first.md", "First body"];
    const second = ["second.md", "Second body"];
    await drop(row("Tail"), [first, second], "before");
    await row("second").waitFor();
    assert.deepEqual(
        children().map((doc) => doc.title),
        ["Parent", "first", "second", "Tail"],
    );
    await drop(row("Tail"), [first, second], "after");
    await page.waitForFunction(
        () =>
            document.querySelector("#nav-docs > .nav-item:nth-child(4) .nav-label")?.textContent ===
            "second",
    );
    assert.deepEqual(
        children().map((doc) => doc.title),
        ["Parent", "Tail", "first", "second"],
    );
    await drop(row("Parent"), [first], "into");
    await page.waitForFunction(() =>
        document.querySelector(
            '#nav-docs [data-source-file="parent.md"] .nav-tree [data-source-file="inbox/first.md"]',
        ),
    );
    assert.deepEqual(
        children()[0].children.map(({ document }) => document.title),
        ["notes", "first"],
    );
    assert.equal(await page.locator(".nav-drop-preview").count(), 0);

    await page.locator("#site-title").click();
    const line = page.locator("#cm .cm-line").filter({ hasText: "Put links here." });
    const linked = ["release (v1).md", "# Release notes\n"];
    await drop(line, [linked]);
    const link = "[release (v1)](inbox/release%20%28v1%29.md)";
    await page.waitForFunction(
        (link) =>
            document
                .querySelector("#cm .cm-content")
                .textContent.includes(`Put ${link}links here.`),
        link,
    );
    assert.equal(readFileSync(join(dir, "inbox", linked[0]), "utf8"), linked[1]);
    assert.equal(
        await page.locator('#nav-docs [data-source-file="inbox/release (v1).md"]').count(),
        0,
    );
    const preview = page.locator("main article").getByRole("link", { name: "release (v1)" });
    await preview.waitFor();
    assert.match(await preview.getAttribute("href"), /\/_files\/file\/inbox%2Frelease/);

    const secondLink = row("second").getByRole("link", { name: "second" });
    assert.equal(
        await secondLink.evaluate((link) => getComputedStyle(link, "::after").content),
        "none",
    );
    await secondLink.dragTo(page.locator("#cm .cm-line").first());
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content").textContent.includes("[second](inbox/second.md)"),
    );
    assert.equal(children().at(-1).title, "second");

    const revision = "Another file with the same name.\n";
    await pick(page, rootAdd, "notes.md", revision);
    await confirm();
    await page.waitForURL((url) => url.pathname.endsWith("/notes-2"));
    assert.equal(children().at(-1).url, "inbox/notes-2.md");
    assert.equal(readFileSync(join(dir, "inbox/notes-2.md"), "utf8"), revision);
    assert.equal(readFileSync(join(dir, "inbox/notes.md"), "utf8"), source);

    await drop(row("Tail"), [["shared.md", "Shared source"]], "into");
    await review.getByLabel("Use existing path for shared.md").selectOption("archive/shared.md");
    await confirm();
    await row("shared").waitFor();
    assert.equal(
        children().find((doc) => doc.title === "Tail").children[0].document.url,
        "archive/shared.md",
    );
    assert.equal(existsSync(join(dir, "inbox/shared.md")), false);

    const deviceFile = join(root, "device-note.md");
    writeFileSync(deviceFile, "From the device");
    const session = await page.context().newCDPSession(page);
    try {
        const bounds = await row("Tail").boundingBox();
        const drag = (type) =>
            session.send("Input.dispatchDragEvent", {
                type,
                x: bounds.x + bounds.width / 2,
                y: bounds.y + 2,
                data: { items: [], files: [deviceFile], dragOperationsMask: 1 },
            });
        await drag("dragEnter");
        await drag("dragOver");
        const preview = page.locator("#nav-docs > .nav-drop-preview");
        await preview.waitFor();
        assert.equal(await preview.innerText(), "Markdown page");
        assert.equal(
            await preview.evaluate((node) => node.nextElementSibling.dataset.sourceFile),
            "tail.md",
        );
        await drag("dragOver");
        await drag("drop");
        await row("device-note").waitFor();
        assert.equal(readFileSync(join(dir, "inbox/device-note.md"), "utf8"), "From the device");
        const titles = children().map((doc) => doc.title);
        assert.equal(titles[titles.indexOf("Tail") - 1], "device-note");
    } finally {
        await session.detach();
    }

    await page.locator("#nav-files a").click();
    const projectFile = page.locator('#files-manager tr[data-path="project-note.md"]');
    await projectFile.waitFor();
    await page.evaluate(() => {
        document.addEventListener("dragover", (event) => {
            if (event.target.closest("#nav-docs"))
                window.projectDropTitle = document.querySelector(
                    ".nav-drop-preview .nav-label",
                )?.textContent;
        });
    });
    await projectFile.dragTo(row("Tail"));
    await row("project-note").waitFor();
    assert.equal(await page.evaluate(() => window.projectDropTitle), "project-note");
    assert.equal(
        children()
            .find((doc) => doc.title === "Tail")
            .children.at(-1).document.url,
        "project-note.md",
    );
}

export async function testWebSidebarMarkdown(page, url) {
    await page.goto(url);
    await page.locator("#editor-open-workspace").click();
    await page.getByRole("tab", { name: "New workspace" }).click();
    await page.getByLabel("Save in", { exact: true }).selectOption("browser");
    await page.getByRole("dialog").getByRole("button", { name: "Create workspace" }).click();
    await page.locator("#cm .cm-content").waitFor();
    await page.locator("#ui-language").selectOption("jpn", { force: true });
    await pick(
        page,
        page.locator("#nav-docs .nav-create"),
        "手引き.md",
        "Browser workspace import",
        "読み込み",
    );
    await page.getByRole("dialog").locator(".dialog-actions button").last().click();
    await page
        .locator("#cm .cm-content")
        .getByText("Browser workspace import", { exact: true })
        .waitFor();
    await page.locator("#nav-docs").getByRole("link", { name: "手引き", exact: true }).waitFor();
    await page.getByRole("button", { name: "ページをダウンロード" }).click();
    const selection = page.getByRole("dialog", { name: "ドキュメントをダウンロード" });
    await selection.getByRole("checkbox", { name: "手引き", exact: true }).waitFor();
    const [download] = await Promise.all([
        page.waitForEvent("download"),
        selection.getByRole("button", { name: "dooc ZIP", exact: true }).click(),
    ]);
    const zip = unzipSync(readFileSync(await download.path()));
    const manifest = parse(new TextDecoder().decode(zip["dooc.yaml"]));
    assert.equal(manifest.document.title, "手引き");
    assert.match(new TextDecoder().decode(zip[manifest.document.url]), /Browser workspace import/);
}
