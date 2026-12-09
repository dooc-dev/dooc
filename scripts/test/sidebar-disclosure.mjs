import assert from "node:assert/strict";

async function testCollapsedIconPaint(page) {
    const icons = await page
        .locator("#nav-docs .nav-item:has(a.cur) > .nav-row")
        .evaluateAll((rows) =>
            rows.map((row) => {
                const icon = row.querySelector(".nav-doc-icon > svg, .doc-icon-frame, a > svg");
                const box = icon.getBoundingClientRect();
                return {
                    x: box.x + box.width / 2,
                    top: box.top,
                    bottom: box.bottom,
                    color: getComputedStyle(icon).color,
                };
            }),
        );
    const top = Math.floor(icons[0].top);
    const clip = {
        x: Math.floor(icons[0].x),
        y: top,
        width: 1,
        height: Math.ceil(icons.at(-1).bottom) - top,
    };
    const strip = await page.screenshot({ clip, scale: "css" });
    const stroke = await page.evaluate(
        async ({ png, accent }) => {
            const img = new Image();
            img.src = `data:image/png;base64,${png}`;
            await img.decode();
            const ctx = new OffscreenCanvas(1, img.height).getContext("2d");
            ctx.drawImage(img, 0, 0);
            const pixels = ctx.getImageData(0, 0, 1, img.height).data;
            ctx.fillStyle = accent;
            ctx.fillRect(0, 0, 1, 1);
            const rgb = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3);
            return Array.from({ length: img.height }, (_, y) =>
                rgb.every((channel, i) => Math.abs(pixels[4 * y + i] - channel) <= 2),
            );
        },
        { png: strip.toString("base64"), accent: icons.at(-1).color },
    );
    for (const [i, icon] of icons.slice(0, -1).entries()) {
        assert.equal(
            stroke[Math.floor((icon.top + icon.bottom) / 2) - top],
            false,
            "The guide stays behind the book",
        );
        const gap = stroke.slice(
            Math.ceil(icon.bottom - 1) - top,
            Math.floor(icons[i + 1].top + 1) - top,
        );
        assert(
            gap.length > 0 && gap.every(Boolean),
            "The painted guide is continuous between books",
        );
    }
}

async function testConnectorMotion(page) {
    await page.locator("#nav-docs").evaluate((tree) => {
        const sidebar = tree.closest("#sidebar");
        const toggle = sidebar.querySelector("#sidebar-toggle");
        const iconSelector =
            ".nav-doc-icon > :is(svg, .doc-icon-frame), a > :is(svg, .doc-icon-frame)";
        const current = tree.querySelector("a.cur").parentElement.querySelector(iconSelector);
        const accent = getComputedStyle(current).color;
        const check = (condition, message) => {
            if (!condition) throw new Error(message);
        };
        const sample = () => {
            for (const row of tree.querySelectorAll(".nav-tree > .nav-item > .nav-row")) {
                if (row.closest("[inert]")) continue;
                const icon = row.querySelector(iconSelector)?.getBoundingClientRect();
                if (!icon) continue;
                const parent = row.parentElement.parentElement.closest(".nav-item");
                const parentRow = parent.querySelector(":scope > .nav-row");
                const parentIcon = parentRow.querySelector(iconSelector).getBoundingClientRect();
                const branch = getComputedStyle(row, "::before");
                const stem = getComputedStyle(parentRow, "::after");
                const x = row.getBoundingClientRect().x + parseFloat(branch.left);
                const name = row.textContent.trim();
                check(
                    Math.abs(x + 0.5 - (parentIcon.x + parentIcon.width / 2)) < 0.1,
                    `Guide runs down the parent icon's center for ${name}`,
                );
                check(
                    Math.abs(x + parseFloat(branch.width) - (icon.x + icon.width / 2)) <= 0.6,
                    `Branch reaches the icon for ${name}`,
                );
                check(
                    Math.abs(x - parentRow.getBoundingClientRect().x - parseFloat(stem.left)) < 0.1,
                    `Parent and child guides meet for ${name}`,
                );
                check(
                    parseFloat(stem.bottom) === 0 && parseFloat(branch.top) === 0,
                    `The guide reaches both row boundaries for ${name}`,
                );
                if (row.parentElement.querySelector(".cur"))
                    check(
                        branch.borderBottomColor === accent && stem.backgroundColor === accent,
                        `The active path stays connected to ${name}`,
                    );
            }
            const box = current.getBoundingClientRect();
            return { center: box.x + box.width / 2, width: sidebar.getBoundingClientRect().width };
        };
        const open = sample();
        toggle.click();
        const motion = sidebar
            .getAnimations({ subtree: true })
            .filter((animation) =>
                ["width", "--nav-icon-x"].includes(animation.transitionProperty),
            );
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
            check(!motion.length, "Reduced motion applies the rail immediately");
            sample();
            toggle.click();
            sample();
            return;
        }
        check(motion.length, "The document tree animates with the sidebar");
        const frames = [0.2, 0.5, 0.8, 1].map((fraction) => {
            for (const animation of motion) {
                animation.pause();
                animation.currentTime = animation.effect.getTiming().duration * fraction;
            }
            return sample();
        });
        const closed = frames.pop();
        for (const frame of frames) {
            const progress = (frame.width - open.width) / (closed.width - open.width);
            check(
                Math.abs(frame.center - open.center - progress * (closed.center - open.center)) <
                    0.1,
                "The selected icon follows the sidebar slide",
            );
        }
        for (const animation of motion)
            animation.currentTime = animation.effect.getTiming().duration / 2;
        const halfway = sample();
        toggle.click();
        const reversed = sample();
        check(
            Math.abs(reversed.center - halfway.center) < 0.1,
            "Reopening mid-slide preserves the icon position",
        );
    });
}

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
    await testConnectorMotion(page);
    await settle();
    for (const width of [240, 220, 200]) {
        await resize(width, wide);
        assert.deepEqual(await positions(), wide, `Page icons keep their rows at ${width}px`);
    }
    await testConnectorMotion(page);
    await settle();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await testConnectorMotion(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await toggle.click();
    await settle();
    assert.deepEqual(
        await positions(),
        wide,
        "The collapsed rail keeps every icon at its original height",
    );
    await testCollapsedIconPaint(page);
    const nested = page.locator("#nav-docs .nav-tree-link.cur");
    const row = await nested.locator("..").boundingBox();
    const rail = await page.locator("#sidebar").boundingBox();
    const title = await nested.locator(".nav-label").textContent();
    const tip = sidebar.getByRole("tooltip");
    await page.mouse.move(rail.x + rail.width / 2, row.y + row.height / 2);
    assert(await tip.isVisible(), "The collapsed title appears immediately on hover");
    assert.equal(await tip.textContent(), title, "Hovering the icon reveals its page title");
    const box = await tip.boundingBox();
    assert(box.x >= rail.x + rail.width && box.x < rail.x + rail.width + 12);
    assert(Math.abs(box.y + box.height / 2 - row.y - row.height / 2) < 1);
    assert.equal(await nested.getAttribute("title"), null, "Only one tooltip is displayed");
    await tip.hover();
    await page.waitForTimeout(180);
    assert(await tip.isVisible(), "The title stays visible under the pointer");
    await page.keyboard.press("Escape");
    assert.equal(await tip.isVisible(), false);
    assert.equal(await nested.getAttribute("title"), title);
    await page.mouse.move(rail.width + 200, row.y);
    await page.keyboard.press("Tab");
    await nested.focus();
    assert.equal(await tip.textContent(), title, "Keyboard focus reveals the same title");
    assert.equal(await nested.getAttribute("aria-describedby"), "sidebar-tooltip");
    await toggle.click();
    await settle();
    await nested.hover();
    assert.equal(await tip.isVisible(), false, "Expanded rows use their visible labels");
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
