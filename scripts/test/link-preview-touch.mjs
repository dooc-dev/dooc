import assert from "node:assert/strict";

export const testTouchLinkPreviews = async (page, url) => {
    let session;
    let dialog;
    let link;
    const errors = [];
    const touch = (type, points = []) =>
        session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    const point = async () => {
        await link.tap({ trial: true });
        const position = await page.waitForFunction(
            (node) => {
                for (const box of node.getClientRects()) {
                    const x = (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2;
                    const y = (Math.max(0, box.top) + Math.min(innerHeight, box.bottom)) / 2;
                    if (node.contains(document.elementFromPoint(x, y))) return { x, y };
                }
            },
            await link.elementHandle(),
        );
        return position.jsonValue();
    };
    const home = async () => {
        // A new touch surface avoids browser gestures and pending navigation from the prior case.
        if (session) {
            await session.detach();
            const previous = page;
            page = await previous.context().newPage();
            page.on("pageerror", (error) => errors.push(error.message));
            await previous.close();
        }
        session = await page.context().newCDPSession(page);
        dialog = page.locator("dialog.link-preview");
        link = page.locator("main article a").filter({ hasText: /^Read the guide$/ });
        await page.goto(url);
        await link.waitFor();
        await page.waitForFunction(() => document.body.dataset.linkPreviews !== undefined);
        await page.evaluate(() => document.fonts.ready);
    };
    const hold = async () => {
        await touch("touchStart", [await point()]);
        await dialog.waitFor();
        await touch("touchEnd");
        await dialog.waitFor();
    };
    const scroll = () =>
        page.evaluate(() => ({
            window: scrollY,
            main: document.querySelector("main").scrollTop,
            pane: document.querySelector(".preview-pane.active")?.scrollTop ?? 0,
        }));
    try {
        await home();
        await link.tap();
        await page.waitForURL(/\/guide(?:\?|$)/);
        assert.equal(await dialog.count(), 0, "A short tap follows the original link");
        await home();
        await hold();
        await dialog.getByRole("button", { name: "Open link", exact: true }).tap();
        await page.waitForURL(/\/guide(?:\?|$)/);
        assert.equal(await dialog.count(), 0, "Open link uses normal document navigation");
        await home();
        await hold();
        assert.equal(page.url(), url, "Releasing a long press does not navigate");
        assert.equal(await dialog.evaluate((node) => node.matches(":modal")), true);
        assert.equal(await dialog.getAttribute("aria-labelledby"), "dooc-link-preview-title");
        const frame = await (await dialog.locator("iframe").elementHandle()).contentFrame();
        await frame.locator("h1").filter({ hasText: "Guide" }).waitFor();
        const before = await scroll();
        const box = await dialog.locator("iframe").boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height * 0.7;
        await touch("touchStart", [{ x, y }]);
        for (let step = 1; step <= 8; step++) {
            await touch("touchMove", [{ x, y: y - step * 15 }]);
            await page.waitForTimeout(20);
        }
        await touch("touchEnd");
        await frame.waitForFunction(() => scrollY > 0);
        // Native inertia consumes taps until the scroll gesture has settled.
        await page.waitForTimeout(800);
        assert.deepEqual(
            await scroll(),
            before,
            "Scrolling the preview leaves the document in place",
        );
        assert.equal(await dialog.locator("iframe").getAttribute("sandbox"), "");
        const thumb = await frame.evaluate(
            () =>
                getComputedStyle(document.documentElement, "::-webkit-scrollbar-thumb")
                    .backgroundColor,
        );
        assert.equal(
            thumb,
            await link.evaluate(
                (node) => getComputedStyle(node, "::-webkit-scrollbar-thumb").backgroundColor,
            ),
            "Preview scrollbars inherit the document theme",
        );
        for (const button of await dialog.getByRole("button").all()) {
            const size = await button.boundingBox();
            assert(
                size.width >= 44 && size.height >= 44,
                "Overlay actions have touch-sized targets",
            );
        }
        await dialog.getByRole("button", { name: "Close", exact: true }).tap();
        await dialog.waitFor({ state: "detached" });
        assert.equal(
            await link.evaluate((node) => node === document.activeElement),
            true,
            "Closing restores focus to the source",
        );
        await page.waitForTimeout(700);
        assert.equal(await dialog.count(), 0, "Restored focus does not reopen the preview");
        await hold();
        const focused = [];
        for (let step = 0; step < 2; step++) {
            await page.keyboard.press("Tab");
            focused.push(await dialog.locator("button:focus").textContent());
        }
        assert.deepEqual(
            focused.sort(),
            ["Close", "Open link"],
            "Tab stays on the overlay controls instead of entering the sandboxed frame",
        );
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
        await hold();
        await page.touchscreen.tap(8, 8);
        await dialog.waitFor({ state: "detached" });
        await touch("touchStart", [await point()]);
        await touch("touchCancel");
        await page.waitForTimeout(700);
        assert.equal(await dialog.count(), 0, "Cancelled touches never open a preview");
        const first = await point();
        await touch("touchStart", [{ ...first, id: 1 }]);
        await touch("touchStart", [
            { ...first, id: 1 },
            { x: first.x + 30, y: first.y + 30, id: 2 },
        ]);
        await page.waitForTimeout(700);
        assert.equal(await dialog.count(), 0, "A second finger cancels the pending preview");
        await touch("touchEnd");
        // A native swipe can keep scrolling past touchEnd and consume the next press.
        await home();
        const origin = await point();
        const initial = await scroll();
        await touch("touchStart", [origin]);
        for (let step = 1; step <= 6; step++) {
            await touch("touchMove", [{ x: origin.x, y: origin.y - step * 12 }]);
            await page.waitForTimeout(20);
        }
        await touch("touchEnd");
        await page.waitForTimeout(700);
        assert.equal(await dialog.count(), 0, "Swiping across a link cancels the long press");
        const after = await scroll();
        assert(
            Object.keys(after).some((key) => after[key] > initial[key]),
            "The same gesture scrolls the document",
        );
        assert.deepEqual(errors, [], "Browser scripts must not raise uncaught errors");
    } finally {
        await session?.detach();
    }
};
