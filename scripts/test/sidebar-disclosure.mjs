import assert from "node:assert/strict";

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
