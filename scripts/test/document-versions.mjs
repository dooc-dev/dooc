import assert from "node:assert/strict";
import { build } from "esbuild";

async function choose(page, id, value) {
    await page.locator(`#${id}`).locator("..").locator("input").click();
    await page.locator(`#${id}-picker button[data-value=${JSON.stringify(value)}]`).click();
}

export async function testDocumentVersionLayout(page) {
    const select = page.locator("#document-version-select");
    await select.locator("option").nth(1).waitFor({ state: "attached" });
    if (await page.locator("body.sidebar-closed").count()) {
        await page.locator("#sidebar-toggle").click();
    }
    const input = select.locator("..").locator("input");
    await input.waitFor({ state: "visible" });
    const check = await input.evaluate((input) => {
        const footer = document.getElementById("document-versions");
        const tools = document.getElementById("nav-tools");
        const status = input.parentElement.querySelector(":scope > .version-status");
        const label = input.closest(".subformat-control").querySelector(".subformat-control-label");
        const box = input.getBoundingClientRect();
        const labelBox = label.getBoundingClientRect();
        return {
            border: getComputedStyle(input).borderTopWidth,
            borderColor: getComputedStyle(input).borderTopColor,
            label: label.textContent,
            floatingLabel:
                labelBox.width > 0 && labelBox.top < box.top && labelBox.bottom > box.top,
            divider: getComputedStyle(footer).borderTopWidth,
            aboveTools:
                !tools ||
                footer.getBoundingClientRect().bottom <= tools.getBoundingClientRect().top,
            number: input.value,
            status: status.textContent,
            statusRight: status.getBoundingClientRect().left > input.getBoundingClientRect().left,
        };
    });
    assert.equal(check.border, "1px");
    assert.equal(check.label, "version");
    assert.equal(check.floatingLabel, true);
    assert.equal(check.divider, "0px");
    assert.equal(check.aboveTools, true);
    assert.match(check.number, /^\d+\.\d+\.\d+$/);
    assert.equal(check.status, "latest");
    assert.equal(check.statusRight, true);
    const footer = page.locator("#document-versions");
    const height = (await footer.boundingBox()).height;
    let resume;
    const hold = new Promise((resolve) => {
        resume = resolve;
    });
    await page.route(
        "**/dooc-client.json",
        async (route) => {
            await hold;
            await route.continue();
        },
        { times: 1 },
    );
    try {
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.locator('#document-versions[aria-busy="true"]').waitFor();
        assert.equal(await footer.locator("input").evaluate((node) => node.placeholder), "");
        assert.equal(await page.locator("#client-loading").textContent(), "");
        assert.equal((await footer.boundingBox()).height, height);
    } finally {
        resume();
    }
    await page.locator('#document-versions[aria-busy="false"]').waitFor();
    assert.equal(await input.inputValue(), check.number);
    assert.equal((await footer.boundingBox()).height, height);
    await input.focus();
    assert.deepEqual(
        await input.evaluate((input) => {
            const style = getComputedStyle(input);
            return [style.borderTopWidth, style.borderTopColor, style.outlineStyle];
        }),
        ["1px", check.borderColor, "none"],
    );
    assert.equal(
        await page.evaluate(async () => {
            const footer = document.getElementById("document-versions");
            await window.__docsRefreshNav?.();
            return document.getElementById("document-versions") === footer;
        }),
        true,
    );
    await input.press("ArrowDown");
    const latest = page.locator("#document-version-select-picker button").first();
    assert.equal(await latest.locator("span").first().textContent(), check.number);
    assert.equal(await latest.locator(".version-status").textContent(), "latest");
    await input.press("Escape");
    for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        if (!(await page.locator("body.sidebar-closed").count()))
            await page.locator("#sidebar-toggle").click();
        await page.waitForFunction(() => document.getElementById("sidebar").clientWidth <= 52);
        const compact = await input.evaluate((input) => {
            const wrapper = input.parentElement;
            const status = wrapper.querySelector(":scope > .version-status");
            const label = input
                .closest(".subformat-control")
                .querySelector(".subformat-control-label");
            const sidebar = document.getElementById("sidebar").getBoundingClientRect();
            const box = input.getBoundingClientRect();
            return {
                visible: input.checkVisibility(),
                labelVisible: label.checkVisibility(),
                statusVisible: status.checkVisibility(),
                fits: box.left >= sidebar.left && box.right <= sidebar.right,
                value: input.value,
                title: input.title,
            };
        });
        assert.equal(compact.visible, true);
        assert.equal(compact.labelVisible, false);
        assert.equal(compact.statusVisible, false);
        assert.equal(compact.fits, true);
        assert.equal(compact.value, check.number);
        assert.match(compact.title, /latest/);
        await input.click();
        assert.notEqual(
            await input.evaluate((field) => getComputedStyle(field).userSelect),
            "none",
        );
        const bounds = await page.locator("#document-version-select-picker").boundingBox();
        assert(bounds && bounds.width >= 180 && bounds.x >= 0 && bounds.x + bounds.width <= width);
        assert.equal(await page.locator("body.sidebar-closed").count(), 1);
        await input.press("Escape");
    }
}

/** Run against an editor fixture with at least two committed document versions. */
export async function testDocumentVersionDrafts(page) {
    const bundle = await build({
        stdin: {
            contents: `import { EditorView } from "@codemirror/view";
                window.testEditorDocument = () => EditorView.findFromDOM(
                    document.querySelector("#cm .cm-content")
                ).state.doc.toString();`,
            resolveDir: import.meta.dirname,
        },
        bundle: true,
        write: false,
        format: "iife",
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const source = () => page.evaluate(() => window.testEditorDocument());
    const versions = page.locator("#document-version-select");
    await versions.locator("option").nth(1).waitFor({ state: "attached" });
    const workspace = await page
        .locator('select[data-workspace-pane][data-active="true"]')
        .evaluate((select) => ({ id: select.id, value: select.value }));
    const previous = await versions.locator("option").last().getAttribute("value");
    const autosave = await page.locator("#opt-autosave").isChecked();
    await page.locator("#opt-autosave").evaluate((input) => {
        input.checked = false;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const editor = page.locator("#cm .cm-content");
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("UNSAVED VERSION TEST");
    const draft = await source();
    assert.equal(await page.locator("#document-draft-select").count(), 0);
    await choose(page, "document-version-select", previous);
    await page.waitForFunction(() => document.body.dataset.versionReadOnly === "true");
    const old = await source();
    assert.doesNotMatch(old, /UNSAVED VERSION TEST/);
    await editor.click();
    await page.keyboard.insertText("FORBIDDEN");
    assert.equal(await source(), old);
    assert.equal(await page.locator("#document-draft-select").count(), 0);
    await choose(page, workspace.id, workspace.value);
    await page.waitForFunction(() => document.body.dataset.versionReadOnly === "false");
    assert.equal(await source(), draft);
    await editor.click();
    await page.keyboard.press("Control+z");
    assert.doesNotMatch(await source(), /UNSAVED VERSION TEST/);
    await page.locator("#opt-autosave").evaluate((input, checked) => {
        input.checked = checked;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }, autosave);
}

/** The latest-only reader displays the version without allowing switching. */
export async function testDocumentVersionReader(page, latestOnly) {
    const versions = page.locator("#document-version-select");
    await versions.locator("option").first().waitFor({ state: "attached" });
    if (latestOnly) {
        assert.equal(await page.locator("#document-versions").isVisible(), true);
        assert.equal(await versions.isDisabled(), true);
        assert.equal(await versions.locator("option").count(), 1);
        return;
    }
    const previous = await versions.locator("option").last().getAttribute("value");
    await choose(page, "document-version-select", previous);
    await page.waitForFunction(
        (version) => new URL(location.href).searchParams.get("version") === version,
        previous,
    );
    await page.reload();
    await page.waitForFunction(
        (version) => document.querySelector("#document-version-select")?.value === version,
        previous,
    );
    const other = page.locator("#nav-docs a:not(.cur)").first();
    if (await other.count()) {
        const destination = new URL(await other.getAttribute("href"), page.url());
        await other.click();
        await page.waitForURL((url) => url.pathname === destination.pathname);
        await page
            .locator("#document-version-select option")
            .first()
            .waitFor({ state: "attached" });
        assert.equal(new URL(page.url()).searchParams.get("version"), previous);
    }
}
