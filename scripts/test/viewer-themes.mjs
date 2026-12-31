import assert from "node:assert/strict";

export async function checkViewerThemes(page) {
    await page.mouse.move(0, 0);
    const palettes = await page.evaluate(async () => {
        const root = document.documentElement;
        const pane = document.querySelector(".preview-pane.active") ?? root;
        root.style.setProperty("--project-accent", "#367ac4");
        const frames = [];
        const model = document.querySelector("main dooc-viewer-dooc-model-viewer").shadowRoot;
        const tree = model.querySelector(".outline");
        const scroll = tree.scrollTop;
        for (const theme of ["light", "dark"]) {
            root.dataset.editorTheme = theme === "dark" ? "light" : "dark";
            pane.dataset.theme = theme;
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            // The document root can match :hover even when the pointer is over the sidebar.
            const reference = getComputedStyle(
                pane.querySelector("article"),
                "::-webkit-scrollbar-thumb",
            );
            const failures = [];
            const playerStyle = (player) => {
                const button = player.querySelector("button[data-paused]");
                const bar = getComputedStyle(player.querySelector(".video-controls"));
                const svg = getComputedStyle(button.firstElementChild);
                const seek = getComputedStyle(player.querySelector(".video-seek"));
                if (bar.gap !== (player.getBoundingClientRect().width <= 260 ? "4px" : "8px"))
                    failures.push(`unexpected player gap ${bar.gap}`);
                return [
                    bar.color,
                    getComputedStyle(button).width,
                    svg.stroke,
                    svg.width,
                    seek.height,
                    seek.appearance,
                ].join(" ");
            };
            const video = playerStyle(document.querySelector("main .video-player"));
            const viewers = new Set();
            for (const host of document.querySelectorAll("main *")) {
                if (!host.shadowRoot || !host.localName.startsWith("dooc-viewer-")) continue;
                const id = host.localName.slice("dooc-viewer-".length);
                viewers.add(id);
                const player = host.shadowRoot.querySelector(".video-player");
                if (player && playerStyle(player) !== video)
                    failures.push(`${id} playback ${playerStyle(player)} vs ${video}`);
                for (const node of host.shadowRoot.querySelectorAll("*")) {
                    const style = getComputedStyle(node);
                    const label = [id, node.localName, node.getAttribute("class")].join(" ");
                    if (style.colorScheme !== theme) failures.push(`${label} scheme`);
                    if (node.matches("input,textarea") && style.accentColor !== "rgb(54, 122, 196)")
                        failures.push(`${label} accent`);
                    if (
                        node.matches("select:not([hidden])") &&
                        (style.appearance !== "base-select" ||
                            getComputedStyle(node, "::picker(select)").borderRadius !== "6px")
                    )
                        failures.push(`${label} dropdown`);
                    if (node.matches('input[type="checkbox"]')) {
                        const mark = getComputedStyle(node, "::after");
                        if (
                            style.appearance !== "none" ||
                            style.width !== "15px" ||
                            (node.checked && mark.borderTopColor !== "rgb(54, 122, 196)")
                        )
                            failures.push(`${label} checkbox`);
                    }
                    if (!/auto|scroll/.test(style.overflow)) continue;
                    const thumb = getComputedStyle(node, "::-webkit-scrollbar-thumb");
                    const bar = getComputedStyle(node, "::-webkit-scrollbar");
                    if (
                        bar.width !== "8px" ||
                        thumb.backgroundColor !== reference.backgroundColor ||
                        thumb.borderRadius !== "8px"
                    )
                        failures.push(
                            `${label} scrollbar ${bar.width} ${thumb.borderRadius} ${thumb.backgroundColor} vs ${pane.localName} ${reference.backgroundColor}`,
                        );
                }
            }
            const canvas = document
                .querySelector("main dooc-viewer-map")
                .shadowRoot.querySelector("canvas");
            frames.push({
                viewers: [...viewers].sort(),
                failures,
                background: getComputedStyle(model.querySelector("aside")).backgroundColor,
                thumb: reference.backgroundColor,
                video,
                map: [...canvas.getContext("2d").getImageData(10, 10, 1, 1).data],
                retained: model.querySelector(".outline") === tree && tree.scrollTop === scroll,
            });
        }
        return frames;
    });
    for (const palette of palettes) {
        assert.deepEqual(palette.viewers, [
            "audio",
            "calendar",
            "dooc-model-viewer",
            "font",
            "lottie",
            "map",
            "psd",
        ]);
        assert.deepEqual(palette.failures, []);
        assert.ok(palette.retained);
    }
    for (const field of ["background", "thumb", "map", "video"])
        assert.notDeepEqual(palettes[0][field], palettes[1][field], field);

    await page.emulateMedia({ forcedColors: "active" });
    const controls = await page
        .locator('main .video-seek, main input[type="checkbox"]')
        .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).appearance));
    assert.ok(controls.length > 6);
    assert.ok(!controls.includes("none"), "Use native sliders and boxes in forced colors");
    const dropdowns = await page
        .locator("main select")
        .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).appearance));
    assert.ok(dropdowns.length > 0 && !dropdowns.includes("base-select"));
    await page.emulateMedia({ forcedColors: "none" });
}

export async function checkDetachedTheme(page, detached) {
    const palette = (element) => {
        const style = getComputedStyle(element);
        const thumb = getComputedStyle(element, "::-webkit-scrollbar-thumb");
        return [
            style.colorScheme,
            style.color,
            style.getPropertyValue("--doc-accent"),
            thumb.backgroundColor,
        ];
    };
    const selector = "dooc-viewer-calendar .agenda";
    const expected = await page.locator(`main ${selector}`).evaluate(palette);
    assert.equal(expected[0], "dark");
    assert.equal(expected[2].trim(), "#367ac4");
    assert.deepEqual(await detached.locator(selector).evaluate(palette), expected);
}
