import assert from "node:assert/strict";
import { primaryArticle } from "./reading-surface.mjs";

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

async function testTooltipTheme(tip) {
    const palettes = await tip.evaluate((bubble) => {
        const root = document.documentElement;
        const { theme, editorTheme } = root.dataset;
        const swatch = document.createElement("span");
        swatch.hidden = true;
        swatch.style.cssText =
            "background:var(--c-surface); color:var(--c-fg); border:1px solid var(--c-line)";
        bubble.closest("#sidebar").append(swatch);
        const colors = (element) => {
            const { backgroundColor, color, borderLeftColor } = getComputedStyle(element);
            return [backgroundColor, color, borderLeftColor];
        };
        const samples = ["light", "dark"].map((scheme) => {
            root.dataset.theme = scheme;
            root.dataset.editorTheme = scheme === "light" ? "dark" : "light";
            return { actual: colors(bubble), expected: colors(swatch) };
        });
        Object.assign(root.dataset, { theme, editorTheme });
        swatch.remove();
        return samples;
    });
    for (const { actual, expected } of palettes)
        assert.deepEqual(actual, expected, "The tooltip uses its sidebar's palette");
}

export async function testCollapsedPageClicks(page) {
    const sidebar = page.locator("#sidebar");
    const toggle = sidebar.locator("#sidebar-toggle");
    const betaRow = sidebar.locator(".nav-row").filter({
        has: page.getByRole("link", { name: "Beta", exact: true }),
    });
    await toggle.click();
    await page.waitForFunction(() => document.getElementById("sidebar").clientWidth <= 52);
    await sidebar.evaluate((element) => {
        const probe = { opened: false, links: [] };
        window.sidebarClickProbe = probe;
        const toggle = element.querySelector("#sidebar-toggle");
        new MutationObserver((records) => {
            if (toggle.ariaExpanded === "true" || records.some((r) => r.oldValue === "true"))
                probe.opened = true;
        }).observe(toggle, { attributeFilter: ["aria-expanded"], attributeOldValue: true });
        element.addEventListener(
            "click",
            (event) => {
                const link = event.target.closest("a[href]");
                if (link) probe.links.push(link.textContent.trim());
            },
            true,
        );
    });
    const icon = betaRow.locator("svg").first();
    await icon.scrollIntoViewIfNeeded();
    const box = await icon.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down({ clickCount: 2 });
    await page.waitForTimeout(550);
    assert.equal(
        await toggle.getAttribute("aria-expanded"),
        "false",
        "The second press stays closed",
    );
    await page.mouse.up({ clickCount: 2 });
    const heading = page.locator(primaryArticle).locator("h1");
    await heading.filter({ hasText: /^Beta$/ }).waitFor();
    const links = ["Beta"];
    const files = sidebar.locator("#nav-files a");
    if (await files.count()) {
        links.push((await files.textContent()).trim());
        await files.dblclick();
        await page.locator("#files-manager").waitFor();
    }
    await toggle.dblclick();
    await heading.filter({ hasText: /^Home$/ }).waitFor();
    await page.waitForTimeout(550);
    assert.deepEqual(await page.evaluate(() => window.sidebarClickProbe), {
        opened: false,
        links: [...links, "Handbook"],
    });
    await betaRow.click();
    await page.locator('#sidebar-toggle[aria-expanded="true"]').waitFor();
    assert.equal(await heading.textContent(), "Home", "One click expands without navigating");
}

export async function testSidebarProjection(page) {
    const sidebar = page.locator("#sidebar");
    const toggle = page.locator("#sidebar-toggle");
    const handle = page.locator("#sidebar-resize");
    if (await page.locator("body.sidebar-closed").count()) {
        await toggle.click();
        await page.locator("body:not(.sidebar-closed)").waitFor();
    }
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
    const source = nested.locator("..");
    const sourceMark = () => source.evaluate((element) => getComputedStyle(element).boxShadow);
    const row = await source.boundingBox();
    const rail = await page.locator("#sidebar").boundingBox();
    const title = await nested.locator(".nav-label").textContent();
    const tip = sidebar.getByRole("tooltip");
    const hoverNested = () => page.mouse.move(rail.x + rail.width / 2, row.y + row.height / 2);
    await hoverNested();
    assert(await tip.isVisible(), "The collapsed title appears immediately on hover");
    assert.equal(await tip.textContent(), title, "Hovering the icon reveals its page title");
    const box = await tip.boundingBox();
    assert(box.x >= rail.x + rail.width && box.x < rail.x + rail.width + 12);
    assert(Math.abs(box.y + box.height / 2 - row.y - row.height / 2) < 1);
    assert.equal(await nested.getAttribute("title"), null, "Only one tooltip is displayed");
    assert.equal(await nested.getAttribute("aria-describedby"), "sidebar-tooltip");
    assert.notEqual(await sourceMark(), "none", "The hovered row is marked");
    await testTooltipTheme(tip);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await tip.isVisible(), false, "Moving onto the bubble immediately hides it");
    assert.equal(await sourceMark(), "none");
    assert.equal(await nested.getAttribute("title"), title);
    await page.keyboard.press("Tab");
    await nested.focus();
    assert.equal(await tip.isVisible(), false, "Keyboard focus alone keeps the title hidden");
    assert.equal(await nested.getAttribute("aria-describedby"), null);
    await hoverNested();
    assert.equal(await tip.textContent(), title);
    const parent = page.locator("#nav-docs .nav-tree-link").filter({ hasText: /^Alpha One$/ });
    await parent.locator("..").hover();
    assert.equal(await tip.textContent(), "Alpha One", "The title follows the hovered row");
    assert.equal(await nested.getAttribute("aria-describedby"), null);
    await page.keyboard.press("Escape");
    assert.equal(await tip.isVisible(), false);
    const site = page.locator("#site-title");
    const original = await site.evaluate((label) => {
        const title = label.textContent;
        label.textContent = "A site title that wraps near the top of the viewport ".repeat(5);
        return title;
    });
    await toggle.hover();
    const header = await toggle.boundingBox();
    const wrapped = await tip.boundingBox();
    assert(wrapped.y >= 0 && wrapped.y + wrapped.height / 2 > header.y + header.height);
    const arrowY = await tip.evaluate(
        (bubble) =>
            bubble.getBoundingClientRect().top +
            bubble.clientTop +
            parseFloat(getComputedStyle(bubble, "::before").top),
    );
    assert(Math.abs(arrowY - (header.y + header.height / 2)) < 1, "The arrow points at the icon");
    assert.equal(await sourceMark(), "none", "Only the new origin is marked");
    await site.evaluate((label, title) => {
        label.textContent = title;
    }, original);
    await toggle.click();
    await page.locator("body:not(.sidebar-closed)").waitFor();
    await settle();
    await nested.hover();
    assert.equal(await tip.isVisible(), false, "Expanded rows use their visible labels");
    await resize(280);
    assert.deepEqual(await positions(), wide, "Widening restores the tree without moving its rows");
}

export async function testSidebarDisclosure(page) {
    if (await page.locator("body.sidebar-closed").count()) {
        await page.locator("#sidebar-toggle").click();
        await page.locator("body:not(.sidebar-closed)").waitFor();
    }
    const branch = (title) =>
        page
            .locator("#nav-groups .nav-row > a")
            .filter({ hasText: new RegExp(`^${title}$`) })
            .locator("..")
            .locator(".nav-tree-toggle");
    const parent = branch("Alpha");
    const child = branch("Alpha One");
    const root = page.locator("[data-nav-root-toggle]");
    const checkDisclosure = async (button, expansion) => {
        const state = await button.evaluate((toggle) => {
            const icon = toggle.querySelector("svg");
            return {
                expansion: toggle.dataset.expansion,
                strokes: [...icon.querySelectorAll("path")]
                    .filter((path) => path.getBoundingClientRect().width > 0)
                    .map((path) => path.getAttribute("class")),
                transform: getComputedStyle(icon).transform,
                animating: icon.getAnimations().length > 0,
            };
        });
        const chevron = { closed: "right", children: "down", all: "double" }[expansion];
        assert.deepEqual(state, {
            expansion,
            strokes: [`nav-chevron-${chevron}`],
            transform: "none",
            animating: false,
        });
    };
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
    await checkDisclosure(parent, "children");
    assert.equal(await child.getAttribute("aria-expanded"), "false");
    await parent.press("Space");
    await checkDisclosure(parent, "all");
    assert.equal(await child.getAttribute("data-expansion"), "children");
    await child.click();
    await checkDisclosure(parent, "children");
    await child.click();
    assert.equal(
        await child.getAttribute("data-expansion"),
        "children",
        "Leaf branches have only two states",
    );
    assert.equal(await parent.getAttribute("data-expansion"), "all");
    await parent.click();
    await checkDisclosure(parent, "closed");
    await root.click();
    await checkDisclosure(root, "all");
    assert.equal(await parent.getAttribute("data-expansion"), "all");
    await root.click();
    assert.equal(await page.locator("#nav-docs").isVisible(), false);
    assert.equal(await root.getAttribute("aria-expanded"), "false");
    await checkDisclosure(root, "closed");
    if (await page.evaluate(() => typeof window.__docsRefreshNav === "function"))
        await page.evaluate(() => window.__docsRefreshNav());
    assert.equal(await page.locator("#nav-docs").isVisible(), false);
    await root.press("Enter");
    await checkDisclosure(root, "children");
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
