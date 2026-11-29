import assert from "node:assert/strict";

export async function testLlmChat(page, url, browserFiles) {
    const requests = [];
    let failure = false;
    let delayReply = false;
    let releaseReply;
    let received;
    await page.route("https://openrouter.ai/api/v1/chat/completions", async (route) => {
        requests.push({ headers: route.request().headers(), body: route.request().postDataJSON() });
        if (delayReply)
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
                          choices: [
                              {
                                  message: {
                                      content: "Reviewed <script>unsafe()</script> as plain text.",
                                  },
                              },
                          ],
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
    await page.locator("[data-llm-open]").click();
    const panel = page.locator("#llm-chat");
    const settings = panel.locator(".llm-settings");
    await settings.locator('[name="name"]').fill("Review model");
    await settings.locator('[name="model"]').fill("test/model");
    await settings.locator('[name="apiKey"]').fill("private-test-key");
    await settings.locator('[type="submit"]').click();
    assert.equal(
        await page.evaluate(() => sessionStorage.getItem("dooc:llm-connections")),
        null,
        "Keys are memory-only by default",
    );
    const layout = await page.evaluate(() => ({
        chat: document.querySelector("#llm-chat").getBoundingClientRect().left,
        editor: document.querySelector("#panel").getBoundingClientRect().right,
        preview: document.querySelector("main").getBoundingClientRect().width,
    }));
    assert(
        layout.chat >= layout.editor - 1 && layout.preview >= 320,
        "Chat docks after the editor without crushing the preview",
    );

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
    const section = page.locator(".preview-pane.active article > h2").first();
    await section.hover();
    await section.locator(".llm-trigger").click();
    await page.locator('.llm-prompt button[type="button"]').click();
    const attached = await panel.locator(".llm-context pre").textContent();
    assert(
        attached.includes("Section body.") &&
            attached.includes("Child body.") &&
            !attached.includes("Excluded sibling."),
        "A heading includes descendants but not its next sibling",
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
    assert.equal(await panel.locator(".llm-context details").count(), 1);
    assert(
        !(await panel.innerText()).includes("private-test-key"),
        "Provider error text cannot expose a key",
    );
    failure = false;
    await send.click();
    await page.waitForFunction(() => document.querySelectorAll(".llm-message").length === 2);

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
    assert.equal(await page.locator(".llm-prompt").count(), 0);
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
    const count = requests.length;
    await send.click();
    await page.waitForFunction(() =>
        document.querySelector("[data-status]").textContent.includes("do not exist"),
    );
    assert.equal(requests.length, count, "Invalid references never fall back to the full document");

    await panel.locator("[data-new]").click();
    await page.locator("#cm .cm-inline-fold").first().click();
    await page.locator("#cm .llm-fold-tools .llm-trigger").first().click();
    await page.locator('.llm-prompt button[type="button"]').click();
    assert(
        (await panel.locator(".llm-context pre").textContent()).includes("Excluded sibling."),
        "A collapsed source fold retains its complete range",
    );
    await panel.locator("[data-new]").click();

    await settings.locator("summary").click();
    await settings.locator('[name="injectKey"]').uncheck();
    await settings.locator('[type="submit"]').click();
    await message.fill("Disabled key");
    await send.click();
    await page.waitForFunction(() =>
        document.querySelector("[data-status]").textContent.includes("Enable API key"),
    );
    assert.equal(requests.length, count, "Disabling key injection stops authenticated requests");
    await settings.locator("summary").click();
    await settings.locator('[name="injectKey"]').check();
    await settings.locator('[name="remember"]').check();
    await settings.locator('[type="submit"]').click();
    await page.reload();
    if (browserFiles) await openSaved();
    await page.waitForSelector("#cm .cm-content");
    await page.locator("[data-llm-open]").click();
    assert.equal(
        await panel.locator("[data-connection] option:checked").textContent(),
        "Review model",
        "Opt-in tab storage restores connections",
    );
    assert.equal(
        await panel.locator(".llm-message").count(),
        0,
        "Reload does not persist conversations",
    );
    await settings.locator("summary").click();
    await settings.locator('[name="remember"]').uncheck();
    assert.equal(await page.evaluate(() => sessionStorage.getItem("dooc:llm-connections")), null);
    await panel.locator("[data-close]").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("body.sidebar-closed").waitFor();
    await page.locator("#sidebar-toggle").click();
    await page.locator("[data-llm-open]").click();
    await panel.waitFor();
    const bounds = await panel.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= 390, "Chat fits a narrow viewport");
    assert(await panel.locator("[data-close]").isVisible(), "The narrow panel remains dismissible");
}
