import assert from "node:assert/strict";
import { primaryArticle } from "./reading-surface.mjs";

export async function testViewerStartup(page, url, product, choice) {
    const theme = choice === "dark-only" ? "dark" : choice;
    const saved = choice === "dark-only" ? "light" : choice;
    let fail = choice === "light";
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme === "dark" ? "light" : "dark" });
    await page.addInitScript((value) => {
        if (window !== window.top) return;
        localStorage.setItem("docs-preview:theme", value);
        localStorage.setItem("docs-editor:theme", value);
        window.startupPalettes = [];
        const sample = () => {
            if (document.querySelector("main")) {
                const schemes = ["html", "#sidebar", "main", ".preview-pane.active", "#panel"]
                    .map((selector) => document.querySelector(selector))
                    .filter(Boolean)
                    .map((el) => getComputedStyle(el).colorScheme)
                    .join(" ");
                if (window.startupPalettes.at(-1) !== schemes) window.startupPalettes.push(schemes);
            }
            requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
    }, saved);
    const outline = Promise.withResolvers();
    const layout = Promise.withResolvers();
    const icons = Promise.withResolvers();
    const fullPage = Promise.withResolvers();
    const requested = [];
    const editor = product === "editor";
    const expectedBody = fail ? /Home body\./ : /Other body\./;
    const mcp = page.locator("#sidebar-display #continuous-reading + #open-mcp");
    const checkMcp = async () => {
        assert.equal(await mcp.isVisible(), editor);
        if (editor) assert(await mcp.isDisabled());
    };
    const bundle = Promise.withResolvers();
    if (editor)
        await page.route("**/assets/mcp.js", async (route) => {
            await bundle.promise;
            await route.continue();
        });
    await page.routeWebSocket(url.replace(/^http/, "ws"), (socket) => {
        const server = socket.connectToServer();
        socket.onMessage((message) => {
            const request = JSON.parse(String(message));
            const path = request.op === "http" ? request.args.url : "";
            const stage = path === "/" ? "page" : new URL(path, url).searchParams.get("startup");
            const gate = { outline, layout, icons, page: fullPage }[stage];
            const unavailable = () =>
                socket.send(
                    JSON.stringify({
                        id: request.id,
                        value: { status: 503, headers: {}, body: "Unavailable" },
                    }),
                );
            const send = () => (stage === "page" && fail ? unavailable() : server.send(message));
            if (gate && !requested.includes(stage)) {
                requested.push(stage);
                gate.resolve(send);
            } else if (stage === "icons" || stage === "layout") {
                // A retry or another selection must work without either preview.
                unavailable();
            } else send();
        });
    });
    await page.goto(url);
    const status = page.locator("#client-loading");
    await page.locator('#nav-groups[aria-busy="true"]').waitFor({ state: "attached" });
    assert.equal(await status.textContent(), "");
    assert.equal(await status.getAttribute("aria-label"), "Loading navigation…");
    await checkMcp();
    const loadingCard = () =>
        status.evaluate((status) => {
            const style = getComputedStyle(status, "::after");
            return (
                style.content !== "none" &&
                style.display === "block" &&
                parseFloat(style.height) >= 80
            );
        });
    assert.equal(await loadingCard(), true);
    const wave = (card) =>
        card.evaluate((el) => {
            const style = getComputedStyle(el, "::after");
            return [style.animationName, style.animationTimingFunction];
        });
    assert.deepEqual(await wave(status), ["reading-shell-wave", "linear"]);
    assert.equal(await page.locator("#sidebar").isVisible(), true);
    assert.equal(await page.locator("main article").count(), 0);
    const background = await page
        .locator("main")
        .evaluate((node) => getComputedStyle(node).backgroundColor);
    const painted = await page.evaluate(
        () => getComputedStyle(document.documentElement).backgroundColor,
    );
    assert.equal(painted, theme === "dark" ? "rgb(16, 19, 22)" : "rgb(255, 255, 255)");
    assert.notEqual(background, theme === "dark" ? "rgb(255, 255, 255)" : "rgb(16, 19, 22)");
    assert.equal(await page.locator("#nav-docs a").count(), 0);
    const releaseNavigation = await outline.promise;
    assert.deepEqual(requested, ["outline"]);
    releaseNavigation();
    const [releaseLayout, releaseIcons, releasePage] = await Promise.all([
        layout.promise,
        icons.promise,
        fullPage.promise,
    ]);
    await page.locator('#nav-groups a[title="Other"]').waitFor({ state: "attached" });
    assert.equal(await page.locator("#site-title").textContent(), "Guide");
    const preview = page.locator("#client-preview");
    assert.equal(await preview.getByRole("heading").innerText(), "Guide");
    assert.equal(await status.textContent(), "");
    assert.equal(await status.getAttribute("aria-label"), "Loading page…");
    assert.equal(await loadingCard(), true);
    assert.equal(await page.locator("#site-icon").isVisible(), false);
    const icon = page.locator('#nav-docs a[title="Other"] img.doc-icon');
    assert.equal(await icon.count(), 0);
    assert.equal(await preview.locator("p").count(), 0);
    const heading = await preview.getByRole("heading").boundingBox();
    releaseLayout();
    await preview.getByText("Home body.").waitFor();
    assert.equal(await preview.getByRole("heading").count(), 1);
    assert.deepEqual(await preview.getByRole("heading").boundingBox(), heading);
    const card = preview.locator(".reading-placeholder");
    assert.deepEqual(await wave(card), ["reading-wave", "linear"]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal((await wave(card))[0], "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    assert.equal(await icon.count(), 0);
    releaseIcons();
    await icon.waitFor({ state: "attached" });
    await page.locator("#site-icon").waitFor();
    assert.equal(await preview.getByText("Home body.").isVisible(), true);
    assert.equal(await page.locator("main article").count(), 0);
    await checkMcp();
    if (fail) {
        releasePage();
        await page.locator("#retry-document").waitFor();
        assert.equal(await preview.count(), 0);
        assert.equal(await loadingCard(), false);
        assert.equal(await status.getAttribute("aria-label"), null);
        assert.equal(await status.innerText(), "Could not load the document. Retry.");
        fail = false;
        await page.locator("#retry-document").click();
        await page.locator("main article").filter({ hasText: "Home body." }).waitFor();
    } else {
        const toggle = page.locator("#sidebar-toggle");
        if ((await toggle.getAttribute("aria-expanded")) === "false") {
            await toggle.click();
            await page.locator('#sidebar-toggle[aria-expanded="true"]').waitFor();
        }
        await page.locator('#nav-groups a[title="Other"]').click();
        await page.locator(primaryArticle).filter({ hasText: "Other body." }).waitFor();
        releasePage();
    }
    await checkMcp();
    bundle.resolve();
    if (editor) await page.locator("#open-mcp:enabled").waitFor();
    await page.waitForLoadState("networkidle");
    const palettes = await page.evaluate(() => window.startupPalettes);
    assert.deepEqual(palettes, [
        (editor ? [theme, theme, theme, theme, saved] : [theme, theme, theme]).join(" "),
    ]);
    assert.equal(await page.evaluate(() => localStorage.getItem("docs-preview:theme")), saved);
    assert.match(await page.locator(primaryArticle).textContent(), expectedBody);
    assert.equal(await status.count(), 0);
    assert.equal(await preview.count(), 0);
    assert.equal(await page.locator(".workspace-dialog").count(), 0);
}
