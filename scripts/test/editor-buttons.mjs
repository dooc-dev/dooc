import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

async function serveHost(page, urls) {
    const entry = import.meta.resolve("@dooc-dev/dooc/editor-buttons");
    const server = createServer((req, res) => {
        if (req.url === "/editor-buttons.js" || req.url === "/editor-buttons-element.js") {
            res.writeHead(200, { "Content-Type": "text/javascript" });
            return res.end(readFileSync(new URL(req.url.slice(1), entry)));
        }
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`<!doctype html><style>
body { margin: 0; } iframe { display: block; border: 0; width: 100vw; height: 100vh; }</style>
<iframe title="Document editor" src="${req.url === "/web" ? urls.web : req.url === "/reader" ? urls.reader : urls.editor}"></iframe><script type="module">
import { connectEditorButtons } from "./editor-buttons.js";
window.clicks = [];
window.button = (tooltip, size) => ({
    icon: '<svg viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7" fill="none" stroke="#738499" stroke-width="2"/></svg>',
    tooltip, size, action: () => clicks.push(tooltip)
});
window.buttons = [button("Back to projects"), button("Two cells", "1:2"), button("Fill", "1:inf")];
window.connection = connectEditorButtons(document.querySelector("iframe"), buttons);
</script>`);
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    page.once("close", () => server.close());
    return `http://localhost:${server.address().port}`;
}

export async function testEditorButtons(page, urls) {
    const host = await serveHost(page, urls);
    await page.goto(host);
    const frame = page.frameLocator("iframe");
    const card = frame.locator("dooc-editor-buttons");
    const row = card.locator(".row");
    const first = card.getByRole("button", { name: "Back to projects" });
    const second = card.getByRole("button", { name: "Two cells" });
    const sidebar = frame.locator("#sidebar");
    const toggle = frame.locator("#sidebar-toggle");
    const settle = () =>
        row.evaluate(async (el) => {
            await new Promise(requestAnimationFrame);
            await Promise.all(el.getAnimations().map((animation) => animation.finished));
        });
    await frame.locator("#cm .cm-content").waitFor();
    await first.waitFor();
    assert.notEqual(host, new URL(urls.editor).origin);
    assert.equal(await first.getAttribute("title"), "Back to projects");
    await first.locator("img").evaluate((icon) => icon.decode());
    const bounds = await row.boundingBox();
    const tools = await frame.locator("#nav-tools").boundingBox();
    assert(bounds.y >= tools.y + tools.height);
    const widths = () =>
        card
            .locator("button")
            .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().width));
    assert.deepEqual(await widths(), [
        bounds.height,
        2 * bounds.height,
        bounds.width - 3 * bounds.height,
    ]);
    await first.click();
    await page.waitForFunction(() => clicks.join() === "Back to projects");
    assert(
        await page.evaluate(() => {
            try {
                connection.setButtons([button("Invalid", "1:0")]);
            } catch (error) {
                return error instanceof TypeError;
            }
            return false;
        }),
    );

    await toggle.click();
    await page.mouse.move(500, 100);
    await settle();
    assert.equal((await row.boundingBox()).width, bounds.height);
    assert.equal((await first.boundingBox()).width, bounds.height);
    await first.hover();
    await second.waitFor();
    await settle();
    assert.equal((await row.boundingBox()).width, bounds.width);
    assert.equal((await sidebar.boundingBox()).width, 52);
    await second.click();
    await page.waitForFunction(() => clicks.at(-1) === "Two cells");
    await page.mouse.move(500, 100);
    await settle();
    assert.equal((await row.boundingBox()).width, bounds.height);
    await frame.locator("#nav-extensions a").focus();
    await page.keyboard.press("Tab");
    assert(await first.evaluate((el) => el.matches(":focus-visible")));
    await page.keyboard.press("Tab");
    assert(await second.evaluate((el) => el.matches(":focus-visible")));

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() =>
        connection.setButtons([
            button("Wide first", "1:3"),
            button("Overflow", "1:9"),
            button("Last", "1:inf"),
        ]),
    );
    const wide = card.getByRole("button", { name: "Wide first" });
    await wide.waitFor();
    assert.equal((await wide.boundingBox()).width, bounds.height);
    await wide.hover();
    assert.equal((await wide.boundingBox()).width, 3 * bounds.height);
    assert.equal(await row.evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
    await page.mouse.wheel(0, 240);
    await row.evaluate(
        (el) =>
            el.scrollLeft ||
            new Promise((resolve) => el.addEventListener("scroll", resolve, { once: true })),
    );
    await page.mouse.move(500, 100);
    await settle();
    assert.equal((await row.boundingBox()).width, bounds.height);
    assert.equal(await row.evaluate((el) => el.scrollLeft), 0);
    await toggle.click();
    await card.getByRole("button", { name: "Last" }).click();
    await page.waitForFunction(() => clicks.at(-1) === "Last");
    assert(await row.evaluate((el) => el.scrollLeft > 0));

    await Promise.all([
        page.waitForEvent("framenavigated", (child) => child.parentFrame() === page.mainFrame()),
        page.evaluate(() => {
            document.querySelector("iframe").src = document.querySelector("iframe").src;
        }),
    ]);
    await frame.locator("#cm .cm-content").waitFor();
    await wide.waitFor();
    await page.evaluate(() => connection.setButtons([]));
    await card.waitFor({ state: "hidden" });
    await page.evaluate(() => connection.setButtons(buttons));
    await first.click();
    await page.waitForFunction(() => clicks.at(-1) === "Back to projects");
    await page.evaluate(() => connection.disconnect());
    await card.waitFor({ state: "hidden" });

    const standalone = await page.evaluate(async () => {
        const { defineEditorButtons } = await import("./editor-buttons.js");
        defineEditorButtons();
        const element = document.createElement("dooc-editor-buttons");
        element.style.width = "240px";
        element.buttons = [
            button("First"),
            button("Flexible A", "1:inf"),
            button("Flexible B", "1:inf"),
        ];
        document.body.append(element);
        const buttons = [...element.shadowRoot.querySelectorAll("button")];
        buttons[2].click();
        return { widths: buttons.map((el) => el.offsetWidth), action: clicks.at(-1) };
    });
    assert.deepEqual(standalone, { widths: [36, 102, 102], action: "Flexible B" });

    await page.goto(`${host}/web`);
    await frame.locator("#editor-open-workspace").click();
    await frame.getByRole("tab", { name: "New", exact: true }).click();
    await frame.getByRole("radio", { name: "Browser storage" }).check();
    await first.waitFor();
    await frame
        .getByRole("dialog")
        .getByRole("button", { name: "Create project", exact: true })
        .click();
    await frame.locator("#cm .cm-content").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await first.click();
    await page.waitForFunction(() => clicks.join() === "Back to projects");

    await page.goto(urls.reader);
    await page.locator("main article").waitFor();
    const readerCard = page.locator("dooc-editor-buttons");
    await readerCard.waitFor({ state: "attached" });
    assert.equal(await readerCard.isVisible(), false);

    await page.evaluate(() => {
        customElements.define(
            "test-workspaces",
            class extends HTMLElement {
                connectedCallback() {
                    this.innerHTML =
                        "<details><summary>Workspace</summary><button>Choose</button></details>";
                    this.querySelector("button").onclick = () =>
                        this.closest("dooc-sidebar-popover").close();
                }
            },
        );
        const picker = document.createElement("dooc-sidebar-popover");
        picker.innerHTML =
            '<button slot="trigger" type="button">Project</button><test-workspaces></test-workspaces>';
        document.querySelector("#nav-status").before(picker);
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    const picker = page.locator("dooc-sidebar-popover");
    const panelTrigger = picker.locator('[slot="trigger"]');
    await panelTrigger.click();
    await picker.locator("summary").click();
    await picker.locator("details button").click();
    await picker.locator("summary").waitFor({ state: "hidden" });
    await panelTrigger.click();
    await picker.locator("details button").waitFor();
    await page.keyboard.press("Escape");
    await picker.locator("summary").waitFor({ state: "hidden" });
    assert.equal(await panelTrigger.getAttribute("aria-expanded"), "false");

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${host}/reader`);
    await frame.locator("main article").waitFor();
    await first.click();
    await page.waitForFunction(() => clicks.join() === "Back to projects");
    await page.evaluate(() => {
        const memberships = { Mika: ["Design", "Handbook"], Akira: ["Research"] };
        let account = "Mika";
        let workspace = memberships[account][0];
        const update = () => {
            const choices = (group, labels, current, select) =>
                labels.map((label) => ({
                    ...button(label),
                    choice: {
                        group,
                        label,
                        selected: label === current,
                        openLabel: group === "Account" ? `Dashboard ${label}` : undefined,
                    },
                    onOpen: () => clicks.push(`Dashboard ${label}`),
                    action() {
                        select(label);
                        update();
                    },
                }));
            connection.setButtons([
                ...choices("Account", Object.keys(memberships), account, (name) => {
                    account = name;
                    workspace = memberships[account][0];
                }),
                {
                    ...button("Add account"),
                    choice: { group: "Account", label: "Add", selected: false },
                },
                ...choices("Workspace", memberships[account], workspace, (name) => {
                    workspace = name;
                }),
                {
                    ...button("Add workspace"),
                    choice: { group: "Workspace", label: "Add", selected: false },
                },
            ]);
        };
        update();
    });
    const trigger = row.getByRole("button");
    await trigger.filter({ hasText: "Design" }).waitFor();
    assert.equal(await trigger.locator("img").count(), 2);
    assert.match(await trigger.innerText(), /Mika\s*Design/);
    for (const label of ["Mika", "Akira"]) {
        await trigger.click();
        await card.locator("summary").filter({ hasText: "Account" }).click();
        await card.getByRole("button", { name: `Dashboard ${label}` }).click();
        await page.waitForFunction((name) => clicks.at(-1) === name, `Dashboard ${label}`);
        assert.match(await trigger.innerText(), /Mika\s*Design/);
    }
    for (const [group, name] of [
        ["Workspace", "Handbook"],
        ["Account", "Akira"],
    ]) {
        await trigger.click();
        assert.deepEqual(await card.locator("details strong").allTextContents(), [
            "Account",
            "Workspace",
        ]);
        await card.locator("summary").filter({ hasText: group }).click();
        await card.getByRole("button", { name, exact: true }).click();
        await trigger.filter({ hasText: name }).waitFor();
    }
    assert.match(await trigger.innerText(), /Akira\s*Research/);
    assert.deepEqual(await card.locator('[aria-label="Workspace"] button').allTextContents(), [
        "Research",
        "Add",
    ]);
    await trigger.click();
    for (const group of ["Workspace", "Account"]) {
        await card.locator("summary").filter({ hasText: group }).click();
        assert.equal(await card.locator("details[open]").count(), 1);
        assert.equal(await card.locator("details[open] > :last-child").innerText(), "Add");
    }
    await card.getByRole("button", { name: "Add", exact: true }).click();
    await page.waitForFunction(() => clicks.at(-1) === "Add account");
    await toggle.click();
    await settle();
    await trigger.click();
    await card.getByRole("group", { name: "Account" }).waitFor();
    await page.keyboard.press("Escape");
    await card.locator(".options").waitFor({ state: "hidden" });
    await page.evaluate(() => window.connection.setButtons([]));
    await card.waitFor({ state: "hidden" });
}
