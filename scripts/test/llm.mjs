import assert from "node:assert/strict";
import { toggleSplitView } from "./editor-layout.mjs";

const catalog = {
    data: [
        {
            id: "test/model",
            name: "Test Model",
            architecture: { input_modalities: ["text"], output_modalities: ["text"] },
            supported_parameters: ["tools"],
            endpoints: ["/api/v1/chat/completions"],
        },
    ],
};
const chooseModel = async (panel, value, query) => {
    const input = panel.locator(".llm-model .language-select-input");
    await input.click();
    await input.fill(query);
    await panel.locator(`.llm-model [role="option"][data-value="${value}"]`).click();
};

export async function testLlmCardTouch(page, url) {
    await page.route("https://openrouter.ai/api/v1/models", (route) =>
        route.fulfill({ status: 503, body: "Unavailable" }),
    );
    await page.goto(url);
    await page.locator("#cm .cm-content").first().waitFor();
    await page.locator("#gear > button").tap();
    await page.locator("#opt-llm").check();
    await page.locator("#gear > button").tap();
    const trigger = page.locator("#panel #cm .llm-trigger").first();
    await trigger.tap();
    const panel = page.locator("#llm-chat");
    const message = panel.locator("#llm-message");
    assert.equal(await panel.locator(".llm-grip svg").count(), 0);
    assert(await panel.locator(".llm-header [data-scope]").textContent());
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
            outline: input.outlineStyle,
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
        outline: "none",
        font: appearance.panelFont,
        panelFont: appearance.panelFont,
        size: "16px",
    });
    await page.waitForFunction(() =>
        document
            .querySelector(".llm-model input")
            .getAttribute("aria-description")
            ?.includes("Model list unavailable"),
    );
    const modelControl = await panel.locator(".llm-model").boundingBox();
    await page.touchscreen.tap(
        modelControl.x + modelControl.width - 10,
        modelControl.y + modelControl.height / 2,
    );
    await panel.locator('.llm-model [data-value="openrouter:openrouter/auto"]').tap();
    assert.equal(await panel.locator('[type="submit"]').isEnabled(), false);
    await panel.locator("[data-llm-settings]").tap();
    const overlay = panel.locator("#llm-provider-overlay");
    assert.equal(await panel.locator(".language-picker").isVisible(), false);
    const overlayBounds = await overlay.boundingBox();
    assert(overlayBounds.x >= 0 && overlayBounds.x + overlayBounds.width <= 390);
    await overlay.locator("[data-settings-close]").tap();
    assert.equal(await message.inputValue(), "Keep this draft while moving");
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
    const catalogRequests = [];
    await page.route("https://openrouter.ai/api/v1/models", async (route) => {
        const request = route.request();
        catalogRequests.push(request);
        assert.equal(request.headers().authorization, undefined);
        assert.equal(request.headers().cookie, undefined);
        assert.equal(request.postData(), null);
        await route.fulfill({ json: catalog });
    });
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
        await page.locator("#editor-open-workspace").click();
        await page.getByLabel("Open from", { exact: true }).selectOption({ index: 0 });
        await page
            .getByRole("dialog")
            .getByRole("button", { name: "Open project", exact: true })
            .click();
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
    const launch = page.locator("#panel").getByRole("button", { name: "Open chat" });
    const gear = page.getByRole("button", { name: "View settings" });
    const llmFeatures = page.getByRole("checkbox", { name: "LLM features" });
    const setLlmFeatures = async (enabled) => {
        await gear.click();
        assert.equal(await llmFeatures.isChecked(), !enabled);
        await llmFeatures.setChecked(enabled);
        const launcher = page.locator("#editor-llm");
        assert.equal(await launcher.isVisible(), enabled);
        assert.equal(await launcher.evaluate((button) => button.hidden), !enabled);
        await llmFeatures.press("Escape");
    };
    assert.equal(await launch.isVisible(), false);
    assert.equal(await page.locator("#llm-chat").count(), 0);
    assert.equal(await page.locator(".llm-trigger:visible").count(), 0);
    await setLlmFeatures(true);
    const panel = page.locator("#llm-chat");
    const settings = panel.locator("#llm-provider-overlay");
    const keySettings = panel.locator("[data-llm-settings]");
    const outsideLaunchers = page
        .locator("#sidebar, main")
        .locator('.llm-trigger, [aria-controls="llm-chat"], a[href$="/_llm"]');
    assert.equal(await outsideLaunchers.count(), 0);
    const lines = page.locator("#panel #cm .cm-line");
    const sectionLines = lines.filter({ has: page.locator(".llm-trigger") });
    await sectionLines.filter({ hasText: "Appendix" }).waitFor();
    assert.deepEqual(
        (await sectionLines.allTextContents()).map((text) => text.trim()),
        ["# Guide", "## Section", "## Next", "Appendix"],
    );
    for (const text of ["### Child", "- Parent item", "```md"]) {
        const line = lines.filter({ hasText: text });
        await line.locator(".cm-inline-fold").click();
        assert.equal(await line.locator(".llm-trigger").count(), 0);
        await line.locator('.cm-inline-fold[aria-expanded="false"]').click();
    }
    const guide = lines.filter({ hasText: /^# Guide$/ });
    const appendix = lines.filter({ hasText: /^Appendix$/ });
    await appendix.locator(".cm-inline-fold").click();
    await guide.locator(".cm-inline-fold").click();
    assert.deepEqual(await sectionLines.allTextContents(), ["# Guide"]);
    assert.equal(await guide.locator(".llm-trigger").count(), 1);
    await guide.locator(".cm-inline-fold").click();
    await appendix.locator('.cm-inline-fold[aria-expanded="false"]').click();
    await page.evaluate(() => window.__docsNavigate("/_llm"));
    await page.locator("#llm-providers input").first().waitFor();
    await toggleSplitView(page);
    await page.waitForSelector("#preview-panes.split");
    assert.equal(await outsideLaunchers.count(), 0);
    await setLlmFeatures(false);
    assert.equal(await page.locator("#llm-providers").count(), 0);
    assert.equal(await page.locator(".preview-pane > .preview-content:visible").count(), 2);
    await setLlmFeatures(true);
    await toggleSplitView(page);
    await page.waitForSelector("#preview-panes:not(.split)");
    await launch.click();
    assert.equal(await panel.locator("[data-model]").inputValue(), "openai:chat-latest");
    const corner = panel.locator("[data-compose-resize]");
    const inputBox = await panel.locator("#llm-message").boundingBox();
    const cornerBox = await corner.boundingBox();
    assert(
        Math.abs(cornerBox.y - inputBox.y) < 6 &&
            Math.abs(cornerBox.x + cornerBox.width - inputBox.x - inputBox.width) < 6,
    );
    await page.mouse.move(cornerBox.x + cornerBox.width / 2, cornerBox.y + cornerBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        cornerBox.x + cornerBox.width / 2,
        cornerBox.y + cornerBox.height / 2 - 60,
        { steps: 5 },
    );
    await page.mouse.up();
    assert((await panel.locator("#llm-message").boundingBox()).height >= inputBox.height + 55);
    await corner.press("ArrowDown");
    await keySettings.click();
    assert.equal(await settings.locator("[data-llm-provider]").count(), 4);
    assert.equal(
        await settings.locator('[name="name"], [name="endpoint"], [name="injectKey"]').count(),
        0,
    );
    assert.equal(await settings.locator("[data-saved]:visible").count(), 0);
    await settings.locator("[data-settings-close]").click();
    const picker = panel.locator(".llm-model .language-select-input");
    assert.equal(await panel.locator("#llm-message").getAttribute("placeholder"), null);
    assert.equal(await panel.locator(".llm-header").innerText(), "");
    assert.equal(await panel.locator("[data-status]").textContent(), "");
    assert.equal(await panel.locator('[type="submit"]').isEnabled(), false);
    const control = await panel.locator(".llm-model").boundingBox();
    const key = await panel.locator(".llm-model > [data-llm-settings]").boundingBox();
    assert(key.x > control.x && key.x + key.width <= control.x + control.width - 20);
    await page.mouse.click(control.x + control.width - 10, control.y + control.height / 2);
    await panel.locator('.llm-model [data-value="openrouter:test/model"]').waitFor();
    assert.equal(
        await panel.locator(".llm-model [role=option]").count(),
        await panel.locator(".llm-model-key").count(),
    );
    await picker.press("Escape");
    assert.equal(
        await panel.isVisible(),
        true,
        "Closing the model menu keeps the conversation open",
    );
    await chooseModel(panel, "openrouter:openrouter/auto", "OpenRouter");
    await panel.locator("#llm-message").fill("Keep the draft while checking a key");
    const draftUrl = page.url();
    await panel.locator("[data-llm-settings]").click();
    const overlay = settings;
    await overlay.waitFor();
    assert.equal(await overlay.locator("[data-llm-provider]").count(), 4);
    assert(
        await overlay
            .locator('[data-llm-provider="openrouter"] input')
            .evaluate((input) => input === document.activeElement),
    );
    await page.keyboard.press("Escape");
    assert.equal(await overlay.isVisible(), false);
    assert.equal(await panel.isVisible(), true);
    assert.equal(page.url(), draftUrl, "Provider settings do not navigate");
    assert.equal(
        await panel.locator("#llm-message").inputValue(),
        "Keep the draft while checking a key",
    );
    assert(
        await panel
            .locator("[data-llm-settings]")
            .evaluate((button) => button === document.activeElement),
    );
    await panel.locator("[data-llm-settings]").click();
    await page.locator("#sidebar-toggle").click();
    assert.equal(await overlay.isVisible(), false, "Clicking outside dismisses settings");
    assert(
        await page
            .locator("#sidebar-toggle")
            .evaluate((button) => button === document.activeElement),
        "Dismissal preserves focus on the clicked control",
    );
    await page.locator("#sidebar-toggle").click();
    await picker.click();
    await picker.fill("gpt-4.1-nano");
    await panel
        .locator('.llm-model [data-value="openai:gpt-4.1-nano"] [data-picker-action]')
        .click();
    await overlay.waitFor();
    assert.equal(await panel.locator("[data-model]").inputValue(), "openai:gpt-4.1-nano");
    assert(
        await overlay
            .locator('[data-llm-provider="openai"] input')
            .evaluate((input) => input === document.activeElement),
    );
    await overlay.locator("[data-settings-close]").click();
    await picker.click();
    await picker.fill("claude-haiku");
    await picker.press("Control+Enter");
    await overlay.waitFor();
    assert(
        await overlay
            .locator('[data-llm-provider="anthropic"] input')
            .evaluate((input) => input === document.activeElement),
    );
    await overlay.locator("[data-settings-close]").click();
    await chooseModel(panel, "openrouter:openrouter/auto", "OpenRouter");
    await keySettings.click();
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
    await settings.locator("[data-settings-close]").click();
    assert.equal(await panel.locator("[data-cancel]").isVisible(), false);
    assert.equal(
        await panel.locator("input[type=password]:visible").count(),
        0,
        "Credentials stay out of the composer",
    );
    assert.equal(await panel.locator("[data-model]").inputValue(), "openrouter:openrouter/auto");
    await panel.locator("[data-new]").click();
    await chooseModel(panel, "openrouter:test/model", "Test Model");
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
    assert.equal(await panel.locator("[data-document], [data-selection]").count(), 0);
    const section = page.locator("#cm .cm-line").filter({ hasText: /^## Section$/ });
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
    await page.locator(".preview-pane.active .toc-current").click();
    assert.equal(await outsideLaunchers.count(), 0);
    await page.keyboard.press("Escape");
    await section.locator(".llm-trigger").focus();
    await page.keyboard.press("Enter");
    assert.equal(await panel.locator("[data-scope]").textContent(), "home.md @L5-L8");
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
    await guide.locator(".llm-trigger").click();
    await message.fill("Explain the folded source");
    await send.click();
    await page.waitForFunction(() => document.querySelectorAll(".llm-message").length === 2);
    assert(
        (await panel.locator(".llm-message pre").textContent()).includes("Excluded sibling."),
        "A collapsed source fold retains its complete range",
    );
    await panel.locator("[data-new]").click();
    count = requests.length;

    await message.fill("Keep this draft in settings");
    const beforeSettings = page.url();
    await panel.locator("[data-llm-settings]").click();
    await overlay.waitFor();
    assert.equal(page.url(), beforeSettings);
    const overlayCard = overlay.locator('[data-llm-provider="openrouter"]');
    await overlayCard.locator("[data-forget]").click();
    assert.equal(await panel.locator("[data-model]").inputValue(), "openrouter:test/model");
    assert.equal(await send.isEnabled(), false);
    assert.equal(
        await panel.locator("[data-llm-settings]").getAttribute("data-key-missing"),
        "true",
    );
    assert.equal(requests.length, count, "Removing a key stops generation");
    assert.equal(await panel.locator("[data-status]").textContent(), "");
    await overlayCard.locator("input").fill("private-test-key");
    assert.equal(await send.isEnabled(), true);
    await overlay.locator("[data-settings-close]").click();
    assert.equal(await message.inputValue(), "Keep this draft in settings");
    assert.equal(await panel.locator("[data-status]").textContent(), "");
    await panel.locator("[data-dock]").click();
    await page.locator('#cm .cm-inline-fold[aria-expanded="false"]').first().click();
    assert(
        (await page.locator("#cm .cm-content").textContent()).includes(
            "Unsaved selected paragraph.",
        ),
        "Opening provider settings retains the editor draft",
    );
    await keySettings.click();
    assert.equal(await card.locator("input").inputValue(), "private-test-key");
    await setLlmFeatures(false);
    assert.equal(await settings.isVisible(), false);
    assert.equal(await panel.isVisible(), false);
    assert.equal(await launch.isVisible(), false);
    assert.equal(await page.locator("#cm .llm-trigger:visible").count(), 0);
    await guide.locator(".cm-inline-fold").click();
    await guide.locator('.cm-inline-fold[aria-expanded="false"]').click();
    await setLlmFeatures(true);
    assert.equal(await panel.isVisible(), false);
    await section.locator(".llm-trigger").click();
    assert.equal(await message.inputValue(), "Keep this draft in settings");
    delayReply = true;
    const pending = new Promise((resolve) => {
        received = resolve;
    });
    await send.click();
    await pending;
    await setLlmFeatures(false);
    await page.waitForFunction(
        () => document.querySelector("#llm-chat [data-status]").textContent === "Cancelled",
    );
    assert.equal(await panel.isVisible(), false);
    delayReply = false;
    releaseReply();
    await page.goto(new URL("_llm", url).href);
    if (browserFiles) await openSaved();
    await page.locator("#cm .cm-content").waitFor();
    assert.equal(await launch.isVisible(), false);
    assert.equal(await panel.count(), 0);
    assert.equal(await page.locator("#cm .llm-trigger:visible, #llm-providers").count(), 0);
    assert.equal(await page.locator(".preview-pane.active > .preview-content").isVisible(), true);
    assert.equal(new URL(page.url()).pathname.endsWith("/_llm"), false);
    assert.equal(catalogRequests.length, 1, "A disabled editor does not request models");
    await setLlmFeatures(true);
    await launch.click();
    assert.equal(
        await panel.locator("[data-model]").inputValue(),
        "openrouter:test/model",
        "Browser cache restores the selected model",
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
        connections.push({ provider: "openai", apiKey: "second-test-key", model: "custom/model" });
        localStorage.setItem("dooc:llm-providers", JSON.stringify(connections));
    });
    await page.waitForFunction(
        () =>
            document.querySelector('[data-model] option[value="openai:custom/model"]')?.dataset
                .keyMissing === "false",
    );
    await chooseModel(panel, "openai:custom/model", "custom/model");
    assert.equal(await send.isEnabled(), true);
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
    await page.waitForFunction(
        () =>
            document.querySelector('[data-model] option[value="openai:custom/model"]')?.dataset
                .keyMissing === "true",
    );
    assert.equal(
        await panel.locator("[data-model]").inputValue(),
        "openai:custom/model",
        "Removing a key preserves the chosen model",
    );
    assert.equal(await send.isEnabled(), false);
    await chooseModel(panel, "openrouter:test/model", "Test Model");
    await otherTab.close();
    await keySettings.click();
    await card.locator("[data-forget]").click();
    await settings.locator("[data-settings-close]").click();
    assert.equal(await page.evaluate(() => localStorage.getItem("dooc:llm-providers")), "[]");
    await panel.locator("[data-close]").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await launch.click();
    await panel.waitFor();
    const bounds = await panel.boundingBox();
    assert(
        bounds.x > 0 && bounds.x + bounds.width === 390,
        "Chat overlays from the right on a narrow viewport",
    );
    assert(await panel.locator("[data-close]").isVisible(), "The narrow panel remains dismissible");
    assert.equal(catalogRequests.length, 2, "The public catalog is cached until reload");
    assert.equal(
        leaks.length,
        0,
        "Credentials never enter dooc requests or workspace WebSocket messages",
    );
}
