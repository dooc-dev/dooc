import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkViewerSize, openResourceTab } from "./interactive-preview.mjs";
import { checkDetachedTheme, checkViewerThemes } from "./viewer-themes.mjs";

async function checkInlineViewport(block) {
    const layout = await block.evaluate((element) => {
        const head = element.querySelector(":scope > .codeblk-head");
        const view = element.querySelector(":scope > .inline-view");
        head.scrollIntoView({ block: "center", behavior: "instant" });
        // Scrolling to the end used to put the canvas over the bottom half of the buttons.
        view.scrollTop = view.scrollHeight;
        const covered = [...head.querySelectorAll(".inline-rule-label")].filter((button) => {
            const { left, top, width, height } = button.getBoundingClientRect();
            return !button.contains(
                document.elementFromPoint(left + width / 2, top + height * 0.8),
            );
        });
        return {
            overflow: [view.scrollWidth - view.clientWidth, view.scrollHeight - view.clientHeight],
            clear: view.getBoundingClientRect().top >= head.getBoundingClientRect().bottom,
            covered: covered.map((button) => button.textContent),
        };
    });
    assert.deepEqual(layout, { overflow: [0, 0], clear: true, covered: [] });
}

async function checkPlayback(main) {
    const audio = main.locator("dooc-viewer-audio");
    const media = audio.locator("audio:not([controls])");
    const waveform = audio.getByLabel("Waveform position");
    await audio.locator(".video-seek").fill("1.5");
    await main
        .page()
        .waitForFunction((slider) => slider.valueAsNumber === 1.5, await waveform.elementHandle(), {
            timeout: 5000,
        });
    await waveform.fill("1");
    await audio.getByText("0:01 / 0:04", { exact: true }).waitFor();
    await audio.getByRole("button", { name: "Mute", exact: true }).click();
    assert.ok(await media.evaluate((el) => el.muted));
    await audio.getByRole("button", { name: "Unmute", exact: true }).click();
    const volume = audio.locator(".video-volume");
    const narrow = await audio.locator(".video-player").evaluate((el) => el.clientWidth <= 420);
    assert.equal(await volume.isVisible(), !narrow);
    if (!narrow) {
        await volume.fill("0.5");
        assert.equal(await media.evaluate((el) => el.volume), 0.5);
    }
    assert.equal(await audio.getByRole("button", { name: "Fullscreen" }).count(), 0);
    for (const [viewer, title] of [
        [audio, "Audio settings"],
        [main.locator("dooc-viewer-lottie:not(.inline-view *)"), "Animation settings"],
        [main.locator("dooc-viewer-dooc-model-viewer").last(), "Animation settings"],
    ]) {
        const button = (name) => viewer.getByRole("button", { name, exact: true });
        await button(title).scrollIntoViewIfNeeded();
        const options = viewer.locator(".video-settings:popover-open");
        await button(title).click();
        const speed = options.locator(".video-speed");
        await speed.press("ArrowRight");
        assert.equal(
            await options.locator(".video-speed-value").innerText({ timeout: 3000 }),
            "1.25×",
        );
        await speed.press("Escape");
        assert.equal(await options.count(), 0);
        await button(title).click();
        await button(title).click();
        assert.equal(await options.count(), 0);
        const seek = viewer.locator(".video-seek");
        const before = Number(await seek.inputValue());
        await button("Play").click();
        await button("Pause").waitFor();
        await main
            .page()
            .waitForFunction(
                ([slider, before]) => slider.valueAsNumber > before,
                [await seek.elementHandle(), before],
                { timeout: 5000 },
            );
        await button("Pause").click();
        await button("Play").waitFor();
        assert.equal(await viewer.locator(".video-speed").inputValue(), "1.25");
    }
    assert.deepEqual(await media.evaluate((el) => [el.paused, el.playbackRate]), [true, 1.25]);
}

async function checkHierarchies(main) {
    const button = (host, name) => host.getByRole("button", { name, exact: true });
    const models = main.locator("dooc-viewer-dooc-model-viewer");
    const blender = models.first();
    const count = () => blender.locator("aside small").innerText();
    await blender.locator("output:empty").waitFor({ state: "attached" });
    const checkModel = await checkViewerSize(blender);
    assert.equal(await count(), "148 / 149");
    await button(blender, "Show Measuring head").click();
    assert.equal(await count(), "116 / 149");
    await button(blender, "Show Calibration").click();
    assert.equal(await count(), "115 / 149");
    await button(blender, "Reset").click();
    await button(blender, "Expand Touch probe").click();
    await button(blender, "Probe housing").click();
    assert.match(await blender.locator(".info").innerText(), /Mesh · Amber/);
    await button(blender, "Isolate").click();
    assert.equal(await count(), "1 / 149");
    await checkModel();
    await button(blender, "Parents").click();
    assert.equal(await button(blender, "Probe housing").getAttribute("aria-pressed"), "true");
    await button(blender, "Expand Probe housing").press("Enter");
    await button(blender, "Expand Steel collar").click();
    await button(blender, "Show Protective sleeve").click();
    assert.equal(await count(), "149 / 149");
    await button(blender, "Reset").click();
    assert.equal(await count(), "148 / 149");
    await button(blender, "Collections").click();
    const canvas = blender.locator("canvas");
    const size = await canvas.boundingBox();
    await canvas.click({ position: { x: size.width * 0.44, y: size.height * 0.52 } });
    await blender.locator('.pick[aria-pressed="true"]').first().waitFor();

    const turbine = models.nth(1);
    await button(turbine, "Expand Rotor").click();
    await button(turbine, "Blade A").click();
    await button(turbine, "Isolate").click();
    assert.equal(await turbine.locator("aside small").innerText(), "1 / 8");
    assert.equal(await button(turbine, "Collections").count(), 0);
    assert.equal(await count(), "148 / 149");

    const psd = main.locator("dooc-viewer-psd");
    const checkPsd = await checkViewerSize(psd);
    const group = psd.locator("summary").filter({ hasText: "Atmosphere" });
    await group.press("Space");
    assert.equal(await button(psd, "Moon study").isVisible(), false);
    await checkPsd();
    await group.press("Enter");
    await button(psd, "Moon study").click();
    assert.match(await psd.locator(".meta").innerText(), /hidden/i);
    await checkPsd();
    await psd.getByRole("checkbox", { name: "Show hidden" }).uncheck();
    assert.equal(await psd.locator("canvas").getAttribute("aria-label"), "Composite");

    const map = main.locator("dooc-viewer-map:has(.kml-tree)");
    const kml = map.locator(".kml-tree");
    const checkMap = await checkViewerSize(map);
    await button(kml, "Taipei").click();
    assert.equal(
        await kml.locator(".kml-path").innerText(),
        "Island cities › East Asia › Taiwan › Taipei (hidden)",
    );
    const taipei = kml.getByLabel("Show Taipei");
    assert.ok(await kml.getByLabel("Show East Asia").evaluate((box) => box.indeterminate));
    await taipei.check();
    assert.equal(
        await kml.getByLabel("Show East Asia").evaluate((box) => box.indeterminate),
        false,
    );
    await kml.getByLabel("Show East Asia").uncheck();
    assert.ok(await taipei.isDisabled());
    assert.equal(await kml.locator(".kml-count").innerText(), "1 of 3 visible");
    await kml.getByLabel("Show East Asia").check();
    assert.ok(await taipei.isChecked());
    assert.equal(await kml.locator(".kml-count").innerText(), "3 of 3 visible");
    await kml.locator("summary").first().click();
    await checkMap();

    const lottie = main.locator("dooc-viewer-lottie:not(.inline-view *)");
    const checkAnimation = await checkViewerSize(lottie);
    for (const name of [
        "Expand Planets",
        "Expand Inner orbit",
        "Trail 1",
        "Select parent Planet 1",
    ]) {
        await button(lottie, name).click();
        await checkAnimation();
    }
    assert.equal(await button(lottie, "Planet 1").getAttribute("aria-pressed"), "true");
    await lottie.locator("summary").click();
    await lottie.locator(".properties strong").getByText("Planet 1", { exact: true }).waitFor();
    await checkAnimation();
}

export async function testCatalogViewers(page, root, start, open, buildBundle) {
    const project = join(root, "catalog-viewers");
    mkdirSync(project);
    const assets = [
        "calendar/launch.ics",
        "psd/landscape.psd",
        "model/gantry.blend",
        "model/turbine.gltf",
        "audio/sweep.wav",
        "map/harbor.geojson",
        "map/islands.kml",
        "font/dm-sans.woff2",
        "lottie/orbit.lottie",
        "lottie/orbit.json",
    ];
    const embeds = assets.map((path) => {
        const file = path.split("/").pop();
        copyFileSync(join("dooc-docs/contents/catalog", path), join(project, file));
        return `![](${file})`;
    });
    copyFileSync("dooc-docs/contents/mp4/workflow.mp4", join(project, "workflow.mp4"));
    embeds.push("![](workflow.mp4)");
    writeFileSync(join(project, "dooc.yaml"), "document:\n  url: demo.md\n  title: Catalog\n");
    writeFileSync(
        join(project, "demo.md"),
        [
            ...embeds,
            readFileSync("dooc-docs/contents/md/catalog/geojson-json.md", "utf8").match(
                /```json[\s\S]*?```/,
            )[0],
            '```json\n{"type":"unrelated","layers":[]}\n```',
        ].join("\n\n"),
    );
    const original = readFileSync(join(project, "launch.ics"), "utf8");
    const check = async (page) => {
        const main = page.locator("main");
        const calendar = main.locator("dooc-viewer-calendar");
        await calendar.locator(".grid").waitFor();
        const checkCalendar = await checkViewerSize(calendar);
        await calendar.getByRole("button", { name: "2027-03-13 · 2 events" }).click();
        await checkCalendar();
        assert.equal(await calendar.locator("article").count(), 2);
        await calendar.getByText("First light", { exact: true }).waitFor();
        await calendar.getByRole("button", { name: "Next month" }).click();
        await checkCalendar();
        await calendar.getByRole("button", { name: "Previous month" }).click();
        const font = main.locator("dooc-viewer-font");
        await font.locator("textarea").waitFor();
        const checkFont = await checkViewerSize(font);
        await font.getByLabel("Font size").fill("86");
        await checkFont();
        await font.getByRole("button", { name: "Reset" }).click();
        await checkFont();
        await font.locator("summary").click();
        await font.getByLabel("Character set").selectOption("Greek");
        await font.getByRole("button", { name: "Ω", exact: true }).click();
        await checkFont();
        const audio = main.locator("dooc-viewer-audio");
        await audio.getByLabel("Waveform position").waitFor();
        const checkAudio = await checkViewerSize(audio);
        await audio.getByRole("button", { name: "Loop", exact: true }).click();
        await checkAudio();
        await audio.getByRole("button", { name: "Reset", exact: true }).click();
        await checkAudio();
        await main.locator("dooc-viewer-map canvas").first().waitFor();
        await main.locator("dooc-viewer-psd canvas").waitFor();
        await main.locator("dooc-viewer-lottie:not(.inline-view *) canvas").waitFor();
        await checkHierarchies(main);
        await checkPlayback(main);
        for (const name of ["map", "lottie"]) {
            const button = main.locator(`button[data-inline-rule="${name}"]`);
            const alternate = main.locator(`.codeblk > .inline-view dooc-viewer-${name}`);
            await alternate.locator("canvas").waitFor();
            const block = button.locator("../..");
            const checkSize = await checkViewerSize(block);
            const json = block.getByRole("button", { name: "JSON", exact: true });
            assert.equal(await json.locator("svg").count(), 1);
            assert.equal(await button.locator("svg").count(), 1);
            assert.equal(await json.getAttribute("aria-pressed"), "false");
            assert.equal(await button.getAttribute("aria-pressed"), "true");
            if (name === "map") {
                await alternate.getByLabel("Feature").selectOption({ label: "Picnic area" });
                const visibility = alternate.getByRole("checkbox", { name: "Show Picnic area" });
                await visibility.uncheck();
                await alternate.getByLabel("Feature").selectOption({ label: "Cove" });
                assert.ok(await alternate.getByRole("checkbox", { name: "Show Cove" }).isChecked());
                await alternate.getByLabel("Feature").selectOption({ label: "Picnic area" });
                assert.equal(await visibility.isChecked(), false);
                await visibility.check();
                await alternate.locator(".properties summary").click();
                await alternate.getByText("tables", { exact: true }).waitFor();
            } else {
                await alternate.getByRole("button", { name: "Play", exact: true }).click();
                await alternate.getByRole("button", { name: "Expand Planets" }).click();
            }
            await checkInlineViewport(block);
            await checkSize();
            await json.click();
            await block.locator("pre").waitFor();
            assert.equal(await json.getAttribute("aria-pressed"), "true");
            assert.equal(await button.getAttribute("aria-pressed"), "false");
            assert.equal(await alternate.count(), 0);
            await checkSize();
            await button.click();
            await alternate.locator("canvas").waitFor();
            assert.equal(await json.getAttribute("aria-pressed"), "false");
            await checkSize();
        }
        assert.equal(await main.locator(".codeblk .inline-rule").count(), 2);
        await checkViewerThemes(page);
    };
    const url = await start("editor", "node", project);
    await open(page, url);
    await check(page);
    const liveTab = await openResourceTab(
        page,
        page.locator(".downloadable-resource:has(dooc-viewer-calendar)"),
    );
    await checkDetachedTheme(page, liveTab);
    await liveTab.close();
    assert.equal(
        await page
            .locator(
                '.cm-textfile[data-file="landscape.psd"],.cm-textfile[data-file="gantry.blend"]',
            )
            .count(),
        0,
    );
    const editor = page.locator('[data-file="launch.ics"] .cm-textfile-editor .cm-content').first();
    await page.locator("#opt-autosave").evaluate((input) => {
        input.checked = false;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page
        .locator('.cm-textfile-controls[data-file="launch.ics"] [aria-expanded=false]')
        .click();
    await editor.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.insertText(original.replace("First light", "Draft only"));
    await page
        .locator("main dooc-viewer-calendar")
        .getByText("Draft only", { exact: true })
        .waitFor();
    assert.equal(readFileSync(join(project, "launch.ics"), "utf8"), original);
    const output = join(root, "catalog-viewers.html");
    const html = (await buildBundle(project, { format: "html" })).data;
    assert.ok(html.includes("dooc-published-calendar"));
    writeFileSync(output, html);
    const offline = await page.context().newPage();
    const requests = [];
    const errors = [];
    offline.on("pageerror", (error) => errors.push(error.message));
    offline.on("request", (request) => {
        if (/^https?:/.test(request.url())) requests.push(request.url());
    });
    await offline.goto(pathToFileURL(output).href);
    await check(offline);
    const detached = await openResourceTab(
        offline,
        offline.locator(".downloadable-resource:has(dooc-published-calendar)"),
    );
    await detached.locator("dooc-viewer-calendar .grid").waitFor();
    await checkDetachedTheme(offline, detached);
    await detached.close();
    const videoTab = await openResourceTab(
        offline,
        offline.locator(".downloadable-resource:has(video)"),
    );
    await videoTab.locator(".video-seek").waitFor();
    assert.equal(await videoTab.locator("video").evaluate((media) => media.controls), false);
    await videoTab.getByRole("button", { name: "Video settings" }).click();
    await videoTab.locator(".video-settings:popover-open").waitFor();
    await videoTab.close();
    for (const [width, height] of [
        [1366, 768],
        [390, 844],
    ]) {
        await offline.setViewportSize({ width, height });
        for (const name of ["map", "lottie"]) {
            const block = offline.locator(`main .codeblk:has(> .inline-view dooc-viewer-${name})`);
            await checkInlineViewport(block);
        }
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    await offline.close();
    const minimum = (await buildBundle(project, { format: "html", viewers: "minimum" })).data;
    assert.ok(!minimum.includes("<dooc-published-"));
    assert.ok(!minimum.includes("export default DoocViewer.default"));
}
