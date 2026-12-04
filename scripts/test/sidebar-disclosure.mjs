import assert from "node:assert/strict";

export async function testSidebarProjection(page) {
    const sidebar = page.locator("#sidebar");
    const toggle = page.locator("#sidebar-toggle");
    const handle = page.locator("#sidebar-resize");
    if (await page.locator("body.sidebar-closed").count()) await toggle.click();
    await page.evaluate(() => {
        window.__docsNavOpen("_document", true);
        for (const name of ["Alpha", "Alpha One"]) {
            const link = [...document.querySelectorAll("#nav-docs .nav-row > a")].find(
                (link) => link.textContent.trim() === name,
            );
            window.__docsNavOpen(link.closest(".nav-item").dataset.docId, true);
        }
    });
    await sidebar.getByRole("link", { name: "Deep", exact: true }).click();
    await page
        .locator("#nav-docs a.cur")
        .filter({ hasText: /^Deep$/ })
        .waitFor();
    const settle = () =>
        sidebar.evaluate(async (el) => {
            await new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
            await Promise.all(
                el
                    .getAnimations({ subtree: true })
                    .map((animation) => animation.finished.catch(() => {})),
            );
        });
    const resize = async (width, expected) => {
        const grip = await handle.boundingBox();
        const x = grip.x + grip.width / 2;
        await page.mouse.move(x, grip.y + 64);
        await page.mouse.down();
        await page.mouse.move(x + width - (await sidebar.boundingBox()).width, grip.y + 64, {
            steps: 5,
        });
        if (expected)
            assert.deepEqual(await positions(), expected, "Icons stay level during the drag");
        await page.mouse.up();
        await settle();
        assert.equal((await sidebar.boundingBox()).width, width);
    };
    const icons = page.locator("#nav-docs .nav-item[data-doc-id] > .nav-row");
    const positions = () =>
        icons.evaluateAll((rows) =>
            rows
                .filter(
                    (row) =>
                        row.checkVisibility({ visibilityProperty: true }) &&
                        !row.closest("[inert]"),
                )
                .map((row) => {
                    const icon = row.querySelector(
                        ".nav-doc-icon > svg, .doc-icon-frame, a > svg.nav-icon",
                    );
                    const box = icon.getBoundingClientRect();
                    return [
                        row.parentElement.dataset.docId,
                        row.getBoundingClientRect().height,
                        box.y + box.height / 2,
                        box.height,
                    ];
                }),
        );
    await settle();
    await resize(280);
    const wide = await positions();
    assert.equal(wide.length, 6);
    for (const width of [240, 220, 200]) {
        await resize(width, wide);
        assert.deepEqual(await positions(), wide, `Page icons keep their rows at ${width}px`);
    }
    await toggle.click();
    await settle();
    assert.deepEqual(
        await positions(),
        wide,
        "The collapsed rail keeps every icon at its original height",
    );
    await toggle.click();
    await settle();
    await resize(280);
    assert.deepEqual(await positions(), wide, "Widening restores the tree without moving its rows");
}

export async function testSidebarDisclosure(page) {
    if (await page.locator("body.sidebar-closed").count())
        await page.locator("#sidebar-toggle").click();
    const branch = (title) =>
        page
            .locator("#nav-groups .nav-row > a")
            .filter({ hasText: new RegExp(`^${title}$`) })
            .locator("..")
            .locator(".nav-tree-toggle");
    const parent = branch("Alpha");
    const child = branch("Alpha One");
    const root = page.locator("[data-nav-root-toggle]");
    await page.evaluate(() => {
        window.__docsNavOpen("_document", true);
        for (const name of ["Alpha", "Alpha One"]) {
            const link = [...document.querySelectorAll("#nav-groups .nav-row > a")].find(
                (link) => link.textContent.trim() === name,
            );
            window.__docsNavOpen(link.closest(".nav-item").dataset.docId, false);
        }
    });
    await parent.click();
    assert.equal(await parent.getAttribute("data-expansion"), "children");
    assert.equal(await child.getAttribute("aria-expanded"), "false");
    await parent.press("Space");
    assert.equal(await parent.getAttribute("data-expansion"), "all");
    assert.equal(await child.getAttribute("data-expansion"), "children");
    await child.click();
    assert.equal(await parent.getAttribute("data-expansion"), "children");
    await child.click();
    assert.equal(
        await child.getAttribute("data-expansion"),
        "children",
        "Leaf branches have only two states",
    );
    assert.equal(await parent.getAttribute("data-expansion"), "all");
    await parent.click();
    assert.equal(await parent.getAttribute("data-expansion"), "closed");
    await root.click();
    assert.equal(await root.getAttribute("data-expansion"), "all");
    assert.equal(await parent.getAttribute("data-expansion"), "all");
    await root.click();
    assert.equal(await page.locator("#nav-docs").isVisible(), false);
    assert.equal(await root.getAttribute("aria-expanded"), "false");
    if (await page.evaluate(() => typeof window.__docsRefreshNav === "function"))
        await page.evaluate(() => window.__docsRefreshNav());
    assert.equal(await page.locator("#nav-docs").isVisible(), false);
    await root.press("Enter");
    assert.equal(await root.getAttribute("data-expansion"), "children");
    assert.equal(await parent.getAttribute("aria-expanded"), "false");
    await root.click();
    if (await page.evaluate(() => typeof window.__docsRefreshNav === "function"))
        await page.evaluate(() => window.__docsRefreshNav());
    assert.equal(await root.getAttribute("data-expansion"), "all");
    await page.reload();
    await page.waitForFunction(
        () => document.querySelector("[data-nav-root-toggle]")?.dataset.expansion === "all",
    );
    assert.equal(await root.getAttribute("data-expansion"), "all", "Expansion survives reload");
    assert.equal(await parent.getAttribute("data-expansion"), "all");
}
