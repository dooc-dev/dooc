import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function testLinkGraph(page, root, start, open, buildBundle) {
    const project = join(root, "page-links");
    mkdirSync(project);
    const long = "Deployment guide with a long title that must remain available in the inspector";
    const pages = Array.from({ length: 14 }, (_, i) => ({
        file: `page-${i}.md`,
        title: i === 0 ? long : `Page ${i}`,
    }));
    writeFileSync(
        join(project, "dooc.yaml"),
        [
            "system: {library: [link-graph]}",
            "document:",
            "  title: Home",
            "  url: home.md",
            "  children:",
            "    - document: {library: link-graph, title: Page map}",
            ...pages.map(({ file, title }) => `    - document: {url: ${file}, title: ${title}}`),
        ].join("\n"),
    );
    writeFileSync(
        join(project, "home.md"),
        "![Page links](dooc.yaml?library=link-graph)\n\n[Guide](page-0.md) [Deleted](removed.md) [Retained](loose.md)",
    );
    writeFileSync(join(project, "loose.md"), "Kept outside the sidebar.");
    for (const [i, { file }] of pages.entries())
        writeFileSync(
            join(project, file),
            i === 0 ? "[Back](home.md) and [Deleted](removed.md)" : `[Previous](page-${i - 1}.md)`,
        );
    await page.setViewportSize({ width: 1800, height: 900 });
    await open(page, await start("editor", "node", project));
    const editor = page.locator("#cm .cm-content");
    await page.locator("#opt-autosave").evaluate((input) => {
        input.checked = false;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await editor.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText(" [Unsaved graph note](draft-only.md).");
    const view = page.locator("main .link-graph-view:visible:not(.reading-neighbors *)");
    const svg = view.locator("svg[data-link-points]");
    const node = (file) => view.locator(`.lg-node[data-file="${file}"]`);
    await node("draft-only.md").getByRole("button").waitFor();
    const draft = await editor.innerText();
    await editor.press("Control+a");
    await editor.press("Control+End");
    const overlay = page.locator("#panel > .link-graph-details");
    const dimensions = () =>
        svg.evaluate((el) => ({
            x: el.viewBox.baseVal.x,
            y: el.viewBox.baseVal.y,
            width: el.viewBox.baseVal.width,
            height: el.viewBox.baseVal.height,
            pixelHeight: el.clientHeight,
            dot: el.querySelector("circle").getBoundingClientRect().width,
        }));
    const settled = () =>
        page.waitForFunction(() => {
            const svg = [
                ...document.querySelectorAll("main svg[data-link-points]:not(.reading-section *)"),
            ].find((el) => el.clientWidth);
            return (
                svg &&
                Math.abs(svg.clientWidth - svg.viewBox.baseVal.width) <= 1 &&
                Math.abs(svg.clientHeight - svg.viewBox.baseVal.height) <= 1 &&
                Math.abs(svg.viewBox.baseVal.x) < 0.1
            );
        });
    await settled();
    const initial = await dimensions();
    const route = page.url();
    assert.equal(await page.getByLabel("Fit to width").count(), 0);
    assert.equal(await view.locator("circle").count(), 18);
    const guide = node("page-0.md").getByRole("link");
    const testViewport = async () => {
        await svg.scrollIntoViewIfNeeded();
        const rect = await svg.boundingBox();
        const tools = view.getByRole("group", { name: "Graph controls" });
        const controls = await tools.boundingBox();
        assert.ok(
            controls.x - rect.x < 20 && rect.y + rect.height - controls.y - controls.height < 20,
        );
        const home = await dimensions();
        const x = Math.floor(rect.x + rect.width * 0.7);
        const y = Math.floor(rect.y + rect.height * 0.4);
        await page.mouse.move(x, y);
        await page.mouse.down({ button: "middle" });
        await page.mouse.move(x - 46, y + 32, { steps: 4 });
        await page.mouse.up({ button: "middle" });
        const pan = await dimensions();
        assert.ok(Math.abs(pan.x - home.x - (46 * home.width) / rect.width) < 1);
        assert.ok(Math.abs(pan.y - home.y + (32 * home.height) / rect.height) < 1);
        await page.mouse.move(x, y);
        const scroll = () => view.evaluate((el) => el.closest(".preview-pane, main").scrollTop);
        const before = await scroll();
        await page.mouse.wheel(0, -180);
        const waitWidth = (width) =>
            page.waitForFunction((n) => {
                const svg = [
                    ...document.querySelectorAll(
                        "main svg[data-link-points]:not(.reading-section *)",
                    ),
                ].find((el) => el.clientWidth);
                return svg && Math.abs(svg.viewBox.baseVal.width - n) < 0.1;
            }, width);
        await waitWidth(pan.width * Math.exp(-0.36));
        const zoom = await dimensions();
        const fx = (x - rect.x) / rect.width;
        const fy = (y - rect.y) / rect.height;
        assert.ok(Math.abs(zoom.x + fx * zoom.width - (pan.x + fx * pan.width)) < 1);
        assert.ok(Math.abs(zoom.y + fy * zoom.height - (pan.y + fy * pan.height)) < 1);
        assert.equal(await scroll(), before);
        await tools.getByRole("button", { name: "Zoom in" }).click();
        await waitWidth(zoom.width * 0.8);
        await tools.getByRole("button", { name: "Zoom out" }).press("Enter");
        await waitWidth(zoom.width);
        await tools.getByRole("button", { name: "Fit graph" }).click();
        await settled();
    };
    await testViewport();
    assert.equal(await editor.innerText(), draft, "Panning preserves the focused editor's draft");
    const checkHover = async () => {
        await page.mouse.move(0, 0);
        const edges = svg.locator(".lg-edge");
        const paint = (edge) =>
            edge.evaluate((el) => {
                const { stroke, strokeWidth, opacity } = getComputedStyle(el);
                return [stroke, strokeWidth, opacity];
            });
        const normal = await paint(edges.first());
        await guide.scrollIntoViewIfNeeded();
        const dot = await node("page-0.md").locator("circle").boundingBox();
        await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
        const connected = svg.locator(".lg-edge.lg-related");
        const accent = await paint(connected.first());
        assert.notDeepEqual(accent, normal);
        await guide.hover({ position: { x: 8, y: 28 } });
        assert.deepEqual(await paint(connected.first()), accent);
        assert.deepEqual(await paint(svg.locator(".lg-edge:not(.lg-related)").first()), normal);
        assert.ok(
            await svg
                .locator(".lg-node")
                .evaluateAll((nodes) => nodes.every((el) => getComputedStyle(el).opacity === "1")),
        );
        await node("page-13.md").getByRole("link").focus();
        assert.equal(
            await node("page-0.md").evaluate((el) => el.classList.contains("lg-related")),
            false,
        );
        await guide.focus();
        await page.mouse.move(0, 0);
        assert.ok((await connected.count()) > 0);
        await guide.evaluate((link) => link.blur());
        assert.equal(await svg.locator(".lg-related").count(), 0);
    };
    await checkHover();
    assert.ok(
        await guide.evaluate(
            (el) =>
                el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === "ellipsis",
        ),
    );
    await guide.focus();
    await page.keyboard.press("Enter");
    await overlay.getByRole("heading", { name: long, exact: true }).waitFor();
    assert.equal(page.url(), route);
    assert.equal(
        await overlay.getByRole("link", { name: "Open page" }).getAttribute("href"),
        await guide.evaluate((link) => link.href),
    );
    await overlay.getByRole("button", { name: /removed\.md/ }).click();
    await overlay.getByText("Missing file", { exact: true }).waitFor();
    assert.equal(await overlay.getByRole("link", { name: "Open page" }).count(), 0);
    await overlay.getByRole("heading", { name: "Incoming links (2)" }).waitFor();
    assert.equal(await overlay.getByRole("link").count(), 2);
    const missing = node("removed.md");
    const red = await missing.locator("circle").evaluate((el) => {
        const style = getComputedStyle(el);
        return { color: style.stroke, dash: style.strokeDasharray };
    });
    assert.notEqual(red.dash, "none");
    assert.notEqual(
        red.color,
        await node("loose.md")
            .locator("circle")
            .evaluate((el) => getComputedStyle(el).stroke),
    );
    await page.keyboard.press("Escape");
    await overlay.waitFor({ state: "detached" });
    assert.ok(await missing.getByRole("button").evaluate((el) => el === document.activeElement));
    assert.match(await editor.innerText(), /Unsaved graph note/);
    await editor.click();
    await editor.press("Control+z");
    assert.doesNotMatch(await editor.innerText(), /Unsaved graph note/);
    await node("draft-only.md").waitFor({ state: "detached" });
    await page.setViewportSize({ width: 390, height: 844 });
    await settled();
    const narrow = await dimensions();
    assert.ok(narrow.width < initial.width && narrow.height === narrow.pixelHeight);
    assert.ok(Math.abs(narrow.dot - initial.dot) < 1);
    await page.locator("#editor-layout").selectOption("pages", { force: true });
    await missing.getByRole("button").click();
    await overlay.getByText("Missing file", { exact: true }).waitFor();
    await overlay.getByRole("button", { name: "Close" }).click();

    await page.setViewportSize({ width: 1440, height: 860 });
    await page.goto(new URL("/_library/link-graph", route).href);
    await page.locator(".link-graph-page .lg-tools").waitFor();
    const full = await svg.boundingBox();
    const pane = await page.locator(".preview-pane.active").boundingBox();
    assert.ok(full.width >= pane.width - 55 && full.y + full.height >= pane.y + pane.height - 2);
    assert.equal(await page.locator("#panel").isVisible(), false);
    await guide.click();
    await overlay.getByRole("heading", { name: long }).waitFor();
    assert.ok((await svg.boundingBox()).width < full.width);
    await overlay.getByRole("button", { name: "Close" }).click();

    await open(page, await start("reader", "node", project), false);
    const checkReaderMap = async () => {
        await page.locator("#sidebar").getByRole("link", { name: "Page map", exact: true }).click();
        await page.locator("main > .link-graph-page .lg-tools").waitFor();
        const area = await page.locator("main").boundingBox();
        const map = await svg.boundingBox();
        assert.ok(map.width >= area.width - 55 && map.y + map.height >= area.y + area.height - 2);
    };
    await checkReaderMap();
    await missing.getByRole("button").click();
    const drawer = page.locator("body > .link-graph-details");
    await drawer.getByRole("heading", { name: "Incoming links (2)" }).waitFor();
    await drawer.getByRole("button", { name: "Close" }).click();
    await guide.click();
    await page.waitForURL((url) => url.pathname === "/page-0");
    writeFileSync(join(project, "removed.md"), "Restored file.");
    const { data } = await buildBundle(project, { format: "html", download: "easy" });
    const publication = join(root, "page-links.html");
    writeFileSync(publication, data);
    await page.goto(pathToFileURL(publication).href);
    await settled();
    assert.equal(await node("removed.md").getByRole("link").count(), 1);
    await guide.click();
    await page.waitForURL((url) => url.hash === "#/page-0");
    await page.goBack();
    await page
        .getByRole("button", { name: "Download page" })
        .and(page.locator(":not(.reading-neighbors *)"))
        .click();
    const card = page.getByRole("dialog", { name: "Download document" });
    await card.getByRole("checkbox", { name: "Select all" }).check();
    const [saved] = await Promise.all([
        page.waitForEvent("download"),
        card.getByRole("button", { name: "HTML", exact: true }).click(),
    ]);
    const offline = join(root, "downloaded-page-links.html");
    await saved.saveAs(offline);
    await page.goto(pathToFileURL(offline).href);
    await settled();
    assert.equal(await view.locator("circle").count(), 17);
    await testViewport();
    await checkHover();
    await checkReaderMap();
    await guide.click();
    await page.waitForURL((url) => url.hash === "#/page-0");
}
