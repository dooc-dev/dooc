import assert from "node:assert/strict";

export async function testLlmCardTouch(page, url) {
    await page.goto(url);
    const trigger = page.locator(".preview-pane.active article > h2 .llm-trigger").first();
    await trigger.tap();
    const panel = page.locator("#llm-chat");
    const message = panel.locator("#llm-message");
    await message.fill("Keep this draft while moving");
    const appearance = await panel.evaluate((node) => {
        const style = getComputedStyle(node),
            input = getComputedStyle(node.querySelector("textarea")),
            backdrop = getComputedStyle(node, "::backdrop");
        return {
            background: style.backgroundColor,
            blur: style.backdropFilter,
            backdrop: backdrop.backgroundColor,
            backdropBlur: backdrop.backdropFilter,
            outline: input.outlineWidth,
            font: input.fontFamily,
            panelFont: style.fontFamily,
            size: input.fontSize,
        };
    });
    assert.deepEqual(appearance, {
        background: "rgba(0, 0, 0, 0)",
        blur: "none",
        backdrop: "rgba(0, 0, 0, 0)",
        backdropBlur: "none",
        outline: "1px",
        font: appearance.panelFont,
        panelFont: appearance.panelFont,
        size: "16px",
    });
    for (const button of await panel.locator(".pbtn:visible").all()) {
        const box = await button.boundingBox(),
            glyph = await button.locator("svg").boundingBox();
        assert(
            box.width >= 44 && box.height >= 44 && glyph.width >= 16 && glyph.height >= 16,
            "Touch targets and icons keep their usable sizes",
        );
    }
    const grip = panel.locator(".llm-grip"),
        before = await panel.boundingBox(),
        handle = await grip.boundingBox();
    const session = await page.context().newCDPSession(page);
    const origin = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [origin] });
    for (let step = 1; step <= 6; step++)
        await session.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: origin.x, y: origin.y - step * 16 }],
        });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const after = await panel.boundingBox();
    assert(
        after.y < before.y && after.y >= 8,
        "Touch dragging moves the card without leaving the screen",
    );
    await session.detach();
    await page.setViewportSize({ width: 320, height: 300 });
    await page.waitForFunction(() => {
        const box = document.querySelector("#llm-chat").getBoundingClientRect();
        return box.right <= innerWidth - 7 && box.bottom <= innerHeight - 7;
    });
    await panel.locator('[type="submit"]').scrollIntoViewIfNeeded();
    const send = await panel.locator('[type="submit"]').boundingBox();
    assert(
        send.x >= 8 && send.x + send.width <= 312 && send.y + send.height <= 292,
        "Send remains reachable in a short viewport",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    // Chromium suppresses taps while the preceding viewport gesture is settling.
    await page.waitForTimeout(800);
    await panel.locator("[data-dock]").tap();
    await page.waitForFunction(
        () => !document.querySelector("#llm-chat").classList.contains("llm-floating"),
    );
    assert.equal(await message.inputValue(), "Keep this draft while moving");
    const docked = await panel.boundingBox();
    assert.equal(docked.x + docked.width, 390);
    await page.keyboard.press("Escape");
    assert.equal(await panel.isVisible(), false);
}

export async function testLlmChat(page, url, browserFiles) {
    const requests = [];
    const leaks = [];
    page.on("request", (request) => {
        if (
            new URL(request.url()).origin === new URL(url).origin &&
            JSON.stringify([request.url(), request.headers(), request.postData()]).includes(
                "private-test-key",
            )
        )
            leaks.push("request");
    });
    page.on("websocket", (socket) =>
        socket.on("framesent", ({ payload }) => {
            if (String(payload).includes("private-test-key")) leaks.push("workspace frame");
        }),
    );
    let failure = false;
    let editSection = false;
    let delayWrite = false;
    let delayReply = false;
    let releaseReply;
    let received;
    await page.route("https://openrouter.ai/api/v1/chat/completions", async (route) => {
        requests.push({ headers: route.request().headers(), body: route.request().postDataJSON() });
        const body = route.request().postDataJSON();
        let response = { content: "Reviewed <script>unsafe()</script> as plain text." };
        if (editSection) {
            const last = body.messages.at(-1);
            const result = last.role === "tool" ? JSON.parse(last.content) : null;
            const name = !result ? "read_section" : "content" in result ? "write_section" : null;
            response = name
                ? {
                      tool_calls: [
                          {
                              id: name,
                              type: "function",
                              function: {
                                  name,
                                  arguments: JSON.stringify(
                                      name === "read_section"
                                          ? {}
                                          : {
                                                content: result.content.replace(
                                                    "Section body.",
                                                    "Edited section.",
                                                ),
                                            },
                                  ),
                              },
                          },
                      ],
                  }
                : {
                      content: result.error
                          ? "Could not update the selected section."
                          : "Updated the selected section.",
                  };
        }
        if (
            delayReply ||
            (delayWrite && response.tool_calls?.[0].function.name === "write_section")
        )
            await new Promise((resolve) => {
                releaseReply = resolve;
                received();
            });
        await route.fulfill({
            status: failure ? 403 : 200,
            contentType: "application/json",
            body: JSON.stringify(
                failure
                    ? { error: "private-test-key must never be displayed" }
                    : {
                          choices: [{ message: response }],
                      },
            ),
        });
    });
    await page.goto(url);
    const openSaved = async () => {
        await page.locator('select[name="mode"]').selectOption("saved");
        await page.getByRole("button", { name: "Open workspace", exact: true }).click();
    };
    if (browserFiles) {
        await page.evaluate(async (files) => {
            const id = "llm-fixture";
            const root = await (
                await (
                    await navigator.storage.getDirectory()
                ).getDirectoryHandle("dooc", { create: true })
            ).getDirectoryHandle(id, { create: true });
            for (const [path, content] of Object.entries(files)) {
                const parts = path.split("/");
                let folder = root;
                for (const part of parts.slice(0, -1))
                    folder = await folder.getDirectoryHandle(part, { create: true });
                const writer = await (
                    await folder.getFileHandle(parts.at(-1), { create: true })
                ).createWritable();
                await writer.write(content);
                await writer.close();
            }
            localStorage.setItem(
                "dooc.browser.workspaces",
                JSON.stringify([{ id, family: id, name: "LLM fixture", manifest: "dooc.yaml" }]),
            );
        }, browserFiles);
        await page.reload();
        await openSaved();
    }
    await page.waitForSelector("#cm .cm-content");
    await page.evaluate(() => {
        const autosave = document.querySelector("#opt-autosave");
        if (autosave) {
            autosave.checked = false;
            autosave.dispatchEvent(new Event("change"));
        }
    });
    await page.locator("#nav-llm a").click();
    const settings = page.locator("main #llm-providers");
    await settings.waitFor();
    assert.equal(await settings.locator("[data-llm-provider]").count(), 4);
    assert.equal(
        await settings.locator('[name="name"], [name="endpoint"], [name="injectKey"]').count(),
        0,
    );
    assert.equal(await settings.locator("[data-saved]:visible").count(), 0);
    const blocked = settings.locator('[data-llm-provider="gemini"]');
    await page.evaluate(() => {
        window.restoreLlmStorage = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === "dooc:llm-providers")
                throw new DOMException("Unavailable", "QuotaExceededError");
            return window.restoreLlmStorage.call(this, key, value);
        };
    });
    await blocked.locator("input").fill("not-saved");
    assert((await blocked.locator(".llm-status").textContent()).includes("Could not save"));
    assert.equal(await blocked.locator("[data-saved]").isVisible(), false);
    await page.evaluate(() => {
        Storage.prototype.setItem = window.restoreLlmStorage;
        delete window.restoreLlmStorage;
    });
    const card = settings.locator('[data-llm-provider="openrouter"]');
    await card.locator("input").fill("private-test-key");
    assert.equal(
        await blocked.locator("input").inputValue(),
        "not-saved",
        "Another provider update preserves a failed key draft",
    );
    await blocked.locator("input").fill("");
    await card.locator("[data-saved]:not([hidden])").waitFor();
    assert.equal(
        await page.evaluate(() => JSON.parse(localStorage.getItem("dooc:llm-providers"))[0].apiKey),
        "private-test-key",
    );
    assert.equal(requests.length, 0, "Saving a key makes no provider request");
    await settings.locator("[data-llm-open]").click();
    const panel = page.locator("#llm-chat");
    assert.equal(await panel.locator("[data-cancel]").isVisible(), false);
    assert.equal(
        await panel.locator("input[type=password]").count(),
        0,
        "Credentials only appear in the central page",
    );
    assert.equal(await panel.locator("[data-connection]").inputValue(), "openrouter");
    assert.equal(await panel.locator("[data-model]").inputValue(), "openrouter/auto");
    await panel.locator("[data-model]").fill("test/model");
    await panel.locator("#llm-message").focus();
    const layout = await page.evaluate(() => ({
        chat: document.querySelector("#llm-chat").getBoundingClientRect(),
        center: document.querySelector("main").getBoundingClientRect(),
        editor: document.querySelector("#panel").getBoundingClientRect(),
        width: innerWidth,
        nav: getComputedStyle(document.querySelector("#sidebar")).display,
    }));
    assert(
        layout.chat.right === layout.width &&
            layout.chat.x >= layout.editor.right - 1 &&
            layout.chat.x >= layout.center.right - 1 &&
            layout.center.width >= 320,
        "Chat occupies the far-right panel after the editor and preserves the central page",
    );
    assert.notEqual(layout.nav, "none", "Navigation remains available on the left");
    await page.goBack();
    await page.locator(".preview-pane.active article:not(.llm-page)").waitFor();

    const source =
        "# Guide\n\nUnsaved selected paragraph.\n\n## Section\nSection body.\n### Child\nChild body.\n## Next\nExcluded sibling.";
    await page.locator("#cm .cm-content").fill(source);
    await page
        .locator(".preview-pane.active article")
        .getByText("Unsaved selected paragraph.", { exact: true })
        .waitFor();
    const message = panel.locator("#llm-message");
    const send = panel.locator('.llm-compose [type="submit"]');
    await message.fill("$rev");
    await panel
        .locator(".llm-suggestions button")
        .getByText("$review-docs", { exact: true })
        .click();
    assert.equal(await message.inputValue(), "$review-docs ");
    await message.fill("/assets/");
    await panel
        .locator(".llm-suggestions button")
        .getByText("/assets/info.svg", { exact: true })
        .click();
    assert.equal(await message.inputValue(), "/assets/info.svg ");
    await message.fill("Review @L3 /assets/info.svg $review-docs");
    await page.waitForFunction(
        () => document.querySelectorAll(".llm-context details").length === 3,
    );
    await send.click();
    await page.waitForFunction(() => document.querySelectorAll(".llm-message").length === 2);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].headers.authorization, "Bearer private-test-key");
    const prompt = requests[0].body.messages[0].content;
    assert(
        prompt.includes("Unsaved selected paragraph.") &&
            prompt.includes("<svg") &&
            prompt.includes("Check clarity."),
    );
    assert(
        !prompt.includes("Excluded sibling.") && !prompt.includes("private-test-key"),
        "Only the selected scope enters the prompt",
    );
    assert.equal(
        await panel.locator(".llm-message script").count(),
        0,
        "Model text never runs as HTML",
    );
    await message.fill("Explain further");
    await send.click();
    await page.waitForFunction(() => document.querySelectorAll(".llm-message").length === 4);
    assert.equal(requests[1].body.messages.length, 3, "Follow-ups carry the same conversation");

    await panel.locator("[data-new]").click();
    await panel.locator("[data-document]").click();
    assert.equal(await panel.locator("[data-scope]").textContent(), "home.md");
    await panel.locator(".llm-context button").click();
    assert.equal(
        await panel.locator("[data-scope]").textContent(),
        "",
        "Removing attached source also removes edit access",
    );
    const section = page.locator(".preview-pane.active article > h2").first();
    await section.hover();
    await section.locator(".llm-trigger").click();
    assert(await panel.evaluate((element) => element.matches(":popover-open")));
    assert.equal(await panel.locator("[data-scope]").textContent(), "home.md @L5-L8");
    const grip = panel.locator(".llm-grip");
    const before = await panel.boundingBox();
    await grip.focus();
    await page.keyboard.press("Shift+ArrowLeft");
    assert((await panel.boundingBox()).x < before.x, "The focused title moves with arrow keys");
    const handle = await grip.boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(12, 12, { steps: 8 });
    await page.mouse.up();
    const dragged = await panel.boundingBox();
    assert(
        dragged.x >= 8 && dragged.y >= 8 && dragged.x < before.x,
        "Dragging stays inside the viewport",
    );
    await message.fill("Explain this section");
    failure = true;
    await send.click();
    await page.waitForFunction(
        () => document.querySelector("[data-status]").dataset.error === "true",
    );
    assert.equal(
        await message.inputValue(),
        "Explain this section",
        "Provider failure preserves the draft",
    );
    const attached = await panel.locator(".llm-message pre").textContent();
    assert(
        attached.includes("Section body.") &&
            attached.includes("Child body.") &&
            !attached.includes("Excluded sibling."),
        "A heading includes descendants but not its next sibling",
    );
    assert(
        !(await panel.innerText()).includes("private-test-key"),
        "Provider error text cannot expose a key",
    );
    failure = false;
    await send.click();
    await page.waitForFunction(() => document.querySelectorAll(".llm-message").length === 2);

    await panel.locator("[data-new]").click();
    await panel.locator("[data-close]").click();
    await section.hover();
    await section.locator(".llm-trigger").click();
    await panel.locator("[data-close]").click();
    await page.locator(".preview-pane.active .toc-current").click();
    await page
        .locator('.preview-pane.active li:has([data-toc-target="section"]) .llm-trigger')
        .click();
    assert.equal(
        await panel.locator("[data-scope]").textContent(),
        "home.md @L5-L8",
        "The table of contents selects the same writable section",
    );
    editSection = true;
    await message.fill("Edit the paragraph in this section.");
    await send.click();
    await panel.getByText("Updated the selected section.", { exact: true }).waitFor();
    assert.deepEqual(
        await panel
            .locator(".llm-messages > *")
            .evaluateAll((items) => items.map((item) => item.dataset.role ?? item.textContent)),
        ["user", "Section read", "Section updated", "assistant"],
    );
    const edited = await page.locator("#cm .cm-content").textContent();
    assert(
        edited.includes("Edited section.") &&
            edited.includes("Child body.") &&
            edited.includes("Excluded sibling."),
    );
    await message.fill("Keep this follow-up draft");
    await panel.locator("[data-dock]").click();
    assert.equal(
        await panel.evaluate((element) => element.classList.contains("llm-floating")),
        false,
    );
    assert.equal(await message.inputValue(), "Keep this follow-up draft");
    assert.equal(await panel.locator(".llm-message").count(), 2, "Docking preserves the thread");
    await page.locator("#cm .cm-content").focus();
    await page.keyboard.press("Control+z");
    await page.waitForFunction(() =>
        document.querySelector("#cm .cm-content").textContent.includes("Section body."),
    );
    assert(
        !(await page.locator("#cm .cm-content").textContent()).includes("Edited section."),
        "One Undo restores the agent edit",
    );

    await panel.locator("[data-new]").click();
    await panel.locator("[data-close]").click();
    await section.hover();
    await section.locator(".llm-trigger").click();
    delayWrite = true;
    const writing = new Promise((resolve) => {
        received = resolve;
    });
    await message.fill("Edit the section again.");
    await send.click();
    await writing;
    assert.equal(
        await panel.locator('.llm-message[data-role="user"]').count(),
        1,
        "The user's turn appears before the agent finishes",
    );
    await panel.locator("[data-dock]").click();
    assert.equal(
        await panel.locator("[data-status]").textContent(),
        "Sending…",
        "Docking keeps pending activity",
    );
    await page
        .locator("#cm .cm-content")
        .fill(source.replace("Excluded sibling.", "Concurrent sibling edit."));
    releaseReply();
    delayWrite = false;
    await panel.getByText("Could not update the selected section.", { exact: true }).waitFor();
    assert(
        (await panel.locator('.llm-activity[data-error="true"]').textContent()).includes(
            "source changed",
        ),
    );
    const concurrent = await page.locator("#cm .cm-content").textContent();
    assert(
        concurrent.includes("Concurrent sibling edit.") &&
            concurrent.includes("Section body.") &&
            !concurrent.includes("Edited section."),
        "Concurrent edits are never overwritten",
    );
    await page.locator("#cm .cm-content").fill(source);
    editSection = false;

    await panel.locator("[data-new]").click();
    delayReply = true;
    const waiting = new Promise((resolve) => {
        received = resolve;
    });
    await message.fill("Cancel this request");
    await send.click();
    await waiting;
    await section.hover();
    await section.locator(".llm-trigger").click();
    assert.equal(
        await panel.locator("[data-scope]").textContent(),
        "",
        "A pending conversation cannot be retargeted",
    );
    await panel.locator("[data-cancel]").click();
    await page.waitForFunction(
        () => document.querySelector("[data-status]").textContent === "Cancelled",
    );
    assert.equal(await message.inputValue(), "Cancel this request");
    assert.equal(await message.isEnabled(), true);
    delayReply = false;
    releaseReply();

    await panel.locator("[data-new]").click();
    await message.fill("Review @L999");
    let count = requests.length;
    await send.click();
    await page.waitForFunction(() =>
        document.querySelector("[data-status]").textContent.includes("do not exist"),
    );
    assert.equal(requests.length, count, "Invalid references never fall back to the full document");

    await panel.locator("[data-new]").click();
    await page.locator("#cm .cm-inline-fold").first().click();
    await page.locator("#cm .llm-fold-tools .llm-trigger").first().click();
    await message.fill("Explain the folded source");
    await send.click();
    await page.waitForFunction(() => document.querySelectorAll(".llm-message").length === 2);
    assert(
        (await panel.locator(".llm-message pre").textContent()).includes("Excluded sibling."),
        "A collapsed source fold retains its complete range",
    );
    await panel.locator("[data-new]").click();
    count = requests.length;

    await panel.locator(".llm-header a").click();
    await settings.waitFor();
    await page.locator('#cm .cm-inline-fold[aria-expanded="false"]').first().click();
    assert(
        (await page.locator("#cm .cm-content").textContent()).includes(
            "Unsaved selected paragraph.",
        ),
        "Opening provider settings retains the editor draft",
    );
    await card.locator("[data-forget]").click();
    assert.equal(await panel.locator("[data-connection]").inputValue(), "");
    await message.fill("Removed key");
    await send.click();
    assert.equal(requests.length, count, "Removing a key stops generation");
    assert((await panel.locator("[data-status]").textContent()).includes("Add an API key"));
    await card.locator("input").fill("private-test-key");
    assert.equal(await panel.locator("[data-status]").textContent(), "");
    await page.reload();
    if (browserFiles) {
        await openSaved();
        await page.locator("#nav-llm a").click();
    }
    await settings.waitFor();
    await settings.locator("[data-llm-open]").click();
    assert.equal(
        await panel.locator("[data-connection] option:checked").textContent(),
        "OpenRouter",
        "Browser cache restores providers",
    );
    assert.equal(
        await panel.locator(".llm-message").count(),
        0,
        "Reload does not persist conversations",
    );
    const otherTab = await page.context().newPage();
    const cacheUrl = new URL("__llm-cache", url).href;
    await otherTab.route(cacheUrl, (route) =>
        route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Cache test</title>",
        }),
    );
    await otherTab.goto(cacheUrl);
    await otherTab.evaluate(() => {
        const connections = JSON.parse(localStorage.getItem("dooc:llm-providers"));
        connections.push({ provider: "openai", apiKey: "second-test-key", model: "gpt-4.1-mini" });
        localStorage.setItem("dooc:llm-providers", JSON.stringify(connections));
    });
    await panel.locator('[data-connection] option[value="openai"]').waitFor({ state: "attached" });
    await panel.locator("[data-connection]").selectOption("openai");
    assert.equal(await panel.locator("[data-model]").inputValue(), "gpt-4.1-mini");
    await otherTab.evaluate(() =>
        localStorage.setItem(
            "dooc:llm-providers",
            JSON.stringify(
                JSON.parse(localStorage.getItem("dooc:llm-providers")).filter(
                    (c) => c.provider !== "openai",
                ),
            ),
        ),
    );
    await panel.locator('[data-connection] option[value="openai"]').waitFor({ state: "detached" });
    assert.equal(await panel.locator("[data-connection]").inputValue(), "openrouter");
    await otherTab.close();
    await card.locator("[data-forget]").click();
    assert.equal(await page.evaluate(() => localStorage.getItem("dooc:llm-providers")), "[]");
    await panel.locator("[data-close]").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await settings.locator("[data-llm-open]").click();
    await panel.waitFor();
    const bounds = await panel.boundingBox();
    assert(
        bounds.x > 0 && bounds.x + bounds.width === 390,
        "Chat overlays from the right on a narrow viewport",
    );
    assert(await panel.locator("[data-close]").isVisible(), "The narrow panel remains dismissible");
    assert.equal(
        leaks.length,
        0,
        "Credentials never enter dooc requests or workspace WebSocket messages",
    );
}
