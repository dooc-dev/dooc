import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { buildBundle, writeBuildOutput } from "../../dist/server/build.js";

export async function testSplitBuild(page, root) {
    const project = join(root, "split-build");
    mkdirSync(join(project, "content"), { recursive: true });
    mkdirSync(join(project, "figures"));
    mkdirSync(join(project, ".dooc/fonts"), { recursive: true });
    copyFileSync(
        new URL("../../packages/server/src/fonts/udev-gothic-regular.woff2", import.meta.url),
        join(project, ".dooc/fonts/Project.woff2"),
    );
    writeFileSync(
        join(project, "dooc.yaml"),
        "title: Split publication\ndefaultLang: eng\ndocs: [guide, next, third]\n",
    );
    const png =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=";
    writeFileSync(join(project, "figures/pixel.png"), Buffer.from(png, "base64"));
    writeFileSync(
        join(project, "figures/frame.html"),
        `<!--fig\ntitle: Embedded image\n-->\n<div><img alt="Inside frame" src="data:image/png;base64,${png}"></div>`,
    );
    writeFileSync(
        join(project, "content/guide.md"),
        "# First page\n\n" +
            "A paragraph before the diagram.\n\n".repeat(40) +
            "![Picture](figures/pixel.png)\n\n![Frame](figures/frame.html)\n\n```mermaid\ngraph TD\n A[First] --> B[Second]\n```\n\n```ts\nconst value = 1;\n```\n",
    );
    writeFileSync(
        join(project, "content/next.md"),
        "# Second page\n\nSecond document content.\n\n![Map](figures/pixel.png)\n",
    );
    writeFileSync(join(project, "content/third.md"), "# Third page\n\nThird document content.\n");
    const bundle = await buildBundle(project, {
        format: "html",
        mode: "static",
        download: "easy",
        split: true,
        maxFileSize: "25MiB",
        maxBuildSize: "100MiB",
    });
    writeBuildOutput(join(project, "build/index.html"), bundle);
    const files = new Map([["index.html", Buffer.from(bundle.data)], ...bundle.files]);
    const requests = [];
    let failed;
    let delayed;
    let release;
    let started;
    const types = {
        html: "text/html",
        js: "text/javascript",
        css: "text/css",
        png: "image/png",
        woff2: "font/woff2",
    };
    const server = createServer((req, res) => {
        const file = new URL(req.url, "http://localhost").pathname.replace(
            /^\/published\/v1\//,
            "",
        );
        requests.push(file);
        const send = () => {
            const data = files.get(file);
            res.writeHead(data ? 200 : 404, {
                "Content-Type": types[file.split(".").at(-1)] ?? "application/octet-stream",
            });
            res.end(data ?? "Missing");
        };
        if (file === failed) {
            failed = undefined;
            res.writeHead(503);
            res.end("Unavailable");
        } else if (file === delayed) {
            delayed = undefined;
            release = () => {
                release = undefined;
                send();
            };
            started();
        } else send();
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
        const url = `http://127.0.0.1:${server.address().port}/published/v1/index.html#/guide`;
        // Exercise explicit page navigation before enabling adjacent-page loading below.
        await page.addInitScript(() => {
            if (window === window.top) localStorage.setItem("docs:continuous-reading", "separate");
        });
        await page.goto(url);
        await page.locator("main article").waitFor();
        await page.locator('#sidebar-display [data-font-picker="reader"]').click();
        const font = page.getByRole("menuitemradio", { name: "Project.woff2" });
        const family = await font.getAttribute("data-font-value");
        await font.click();
        assert.equal(
            await page.locator("article [data-mermaid]").getAttribute("data-mermaid"),
            "pending",
        );
        await page.getByRole("button", { name: "Download page" }).click();
        const dialog = page.getByRole("dialog", { name: "Download document" });
        for (const [label, filename] of [
            ["HTML", "guide.html"],
            ["dooc ZIP", "guide.zip"],
        ]) {
            const [download] = await Promise.all([
                page.waitForEvent("download"),
                dialog.getByRole("button", { name: label, exact: true }).click(),
            ]);
            assert.equal(download.suggestedFilename(), filename);
            if (filename.endsWith(".html")) {
                const saved = readFileSync(await download.path(), "utf8");
                assert.ok(saved.includes(`data:image/png;base64,${png}`));
                assert.ok(saved.includes("data:font/woff2;base64,"));
                assert.ok(saved.includes("SIL OPEN FONT LICENSE"));
                const file = join(project, "downloaded.html");
                await download.saveAs(file);
                const copy = await page.context().newPage();
                await copy.goto(pathToFileURL(file).href);
                assert.equal(await copy.locator("#sidebar, #panel").count(), 0);
                assert.ok(
                    await copy
                        .locator("article [data-mermaid] img")
                        .evaluate((img) => img.complete && img.naturalWidth > 0),
                );
                assert.ok(
                    await copy
                        .locator("article:visible")
                        .evaluate(
                            (article, family) =>
                                getComputedStyle(article).fontFamily.includes(family),
                            family,
                        ),
                );
                assert.equal(
                    await copy.evaluate(
                        async (family) => (await document.fonts.load(`12px "${family}"`)).length,
                        family,
                    ),
                    1,
                );
                assert.equal(await copy.locator("article h1").first().innerText(), "First page");
                assert.equal(
                    await copy.evaluate(
                        async () => (await document.fonts.load('12px "UDEV Gothic"')).length,
                    ),
                    1,
                );
                await copy.close();
            } else {
                const zip = unzipSync(readFileSync(await download.path()));
                assert.equal(
                    new TextDecoder().decode(zip["content/guide.md"]),
                    readFileSync(join(project, "content/guide.md"), "utf8"),
                );
            }
        }
        await dialog.locator('input[value="next"]').check();
        const [book] = await Promise.all([
            page.waitForEvent("download"),
            dialog.getByRole("button", { name: "HTML", exact: true }).click(),
        ]);
        const file = join(project, "downloaded-reader.html");
        await book.saveAs(file);
        const reader = await page.context().newPage();
        const network = [];
        await reader.route(/^https?:/, (route) => {
            network.push(route.request().url());
            return route.abort();
        });
        await reader.goto(pathToFileURL(file).href);
        await reader.locator("#nav-docs a").filter({ hasText: /guide/i }).first().click();
        await reader.getByRole("heading", { name: "First page" }).waitFor();
        assert.ok(
            await reader
                .locator("article [data-mermaid] img")
                .evaluate((img) => img.complete && img.naturalWidth > 0),
        );
        await reader.locator('#nav-docs a[href="#/next"]').click();
        await reader.getByText("Second document content.", { exact: true }).waitFor();
        assert.deepEqual(network, []);
        await reader.close();
        await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await page.waitForFunction(() =>
            [...document.querySelectorAll("main img")].some((img) => img.naturalWidth === 1),
        );
        const frame = page.frameLocator('iframe[data-doc-figure-frame="html"]');
        await frame.locator("img").waitFor();
        assert.equal(
            await frame.locator("img").evaluate((img) => img.complete && img.naturalWidth === 1),
            true,
        );
        await page.locator("[data-mermaid]").scrollIntoViewIfNeeded();
        await page.locator('[data-mermaid="ready"] svg').waitFor();
        await page.evaluate(() => document.fonts.ready);
        assert.ok(
            requests.some((file) => file.endsWith(".woff2")),
            "CSS fonts must resolve from nested hosting paths",
        );
        assert.ok(
            requests.some((file) => /dooc-assets\/[a-f0-9]+\/.*\.js/.test(file)),
            "ESM diagram chunks must load",
        );
        const nextFile = await page.locator('template[data-route="next"]').getAttribute("data-src");
        await page.locator("#sidebar").evaluate((element) => {
            element.dataset.retained = "yes";
        });
        delayed = nextFile.slice(2);
        const waiting = new Promise((resolve) => {
            started = resolve;
        });
        await page.locator('#nav-groups a[href="#/next"]').click();
        await waiting;
        assert.equal(
            await page.locator('#nav-groups a[href="#/next"]').getAttribute("aria-current"),
            "page",
        );
        assert.equal(await page.locator("main").getAttribute("aria-busy"), "true");
        await page.locator("#sidebar-toggle").click();
        assert.equal(await page.locator("#sidebar-toggle").getAttribute("aria-expanded"), "false");
        await page.locator("#sidebar-toggle").click();
        await page.locator('body:not(.sidebar-closed) #nav-groups a[href="#/third"]').click();
        await page.waitForFunction(() =>
            document.querySelector("main").textContent.includes("Third document content."),
        );
        release();
        await page.locator('#nav-groups a[href="#/third"] [data-nav-loading="complete"]').waitFor();
        assert.equal(
            await page.locator('#nav-groups a[href="#/next"] [data-nav-loading]').count(),
            0,
        );
        assert.match(await page.locator("main").textContent(), /Third document content/);
        assert.equal(await page.locator("#sidebar").getAttribute("data-retained"), "yes");
        await page.locator('#nav-groups a[href="#/next"]').click();
        await page.waitForFunction(() =>
            document.querySelector("main").textContent.includes("Second document content."),
        );
        failed = nextFile.slice(2);
        await page.goto(url.replace("index.html#", "index.html?retry#"));
        await page.locator("main article").waitFor();
        await page.locator('#nav-groups a[href="#/next"]').click();
        await page.locator('main [role="alert"]').waitFor();
        assert.equal(await page.locator("[data-nav-loading]").count(), 0);
        assert.match(await page.locator('main [role="alert"]').textContent(), /503/);
        assert.equal(await page.locator("#sidebar").isVisible(), true);
        await page.locator('#nav-groups a[href="#/guide"]').click();
        await page.locator("main article").waitFor();
        await page.locator('#nav-groups a[href="#/next"]').click();
        await page.waitForFunction(() =>
            document.querySelector("main").textContent.includes("Second document content."),
        );
        await page.goto(url.replace("index.html#", "index.html?continuous#"));
        await page.locator("main article").waitFor();
        const layoutFile = await page
            .locator('template[data-reading-layout="next"]')
            .getAttribute("data-src");
        delayed = layoutFile.slice(2);
        const layoutRequested = new Promise((resolve) => {
            started = resolve;
        });
        failed = nextFile.slice(2);
        const failure = page.waitForResponse((response) => response.status() === 503);
        await page.getByRole("button", { name: "Page layout", exact: true }).click();
        await page.getByRole("menuitemradio", { name: "Joined pages", exact: true }).click();
        const adjacent = page.locator('.reading-section[data-reading-path="/next"]');
        const skeleton = adjacent.locator(".reading-placeholder");
        await adjacent.scrollIntoViewIfNeeded();
        await layoutRequested;
        await failure;
        const releaseLayout = release;
        delayed = nextFile.slice(2);
        const retrying = new Promise((resolve) => {
            started = resolve;
        });
        releaseLayout();
        await adjacent.locator(".reading-layout").getByText("Second document content.").waitFor();
        const wave = () => skeleton.evaluate((el) => getComputedStyle(el, "::after").animationName);
        assert.equal(await wave(), "reading-wave");
        await page.emulateMedia({ reducedMotion: "reduce" });
        assert.equal(await wave(), "none");
        await retrying;
        assert.equal(await adjacent.getByRole("button", { name: "Retry" }).count(), 0);
        assert.equal(await adjacent.getAttribute("aria-busy"), "true");
        assert.equal(await skeleton.isVisible(), true);
        assert.ok((await skeleton.boundingBox()).height >= 80);
        release();
        await adjacent
            .locator("article:not(.reading-layout)")
            .getByText("Second document content.", { exact: true })
            .waitFor();
        assert.equal(await skeleton.count(), 0);
        assert.equal(await adjacent.getAttribute("aria-busy"), null);
        const requestsBeforeTurn = requests.filter((file) => file === nextFile.slice(2)).length;
        await page.locator("main").hover();
        await page.mouse.wheel(0, 1);
        await adjacent
            .locator("article h1")
            .first()
            .evaluate((heading) => {
                const scroller = heading.closest("main");
                const line =
                    scroller.getBoundingClientRect().top + Math.min(scroller.clientHeight / 3, 120);
                scroller.scrollTop += heading.getBoundingClientRect().top - line + 2;
            });
        await page.waitForFunction(
            () => document.body.dataset.documentPath === "/next" && location.hash === "#/next",
        );
        await page.evaluate(
            () =>
                new Promise((resolve) =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
        );
        assert.equal(
            new URL(page.url()).hash,
            "#/next",
            "The page stays selected after its sticky toolbar moves",
        );
        await page.locator('#nav-groups a.cur[aria-current="page"][href="#/next"]').waitFor();
        assert.equal(await page.locator("#sidebar a.cur").count(), 1);
        assert.equal(
            requests.filter((file) => file === nextFile.slice(2)).length,
            requestsBeforeTurn,
        );
        return {
            files: files.size,
            bytes: bundle.bytes,
            largest: Math.max(...[...files.values()].map((data) => data.length)),
        };
    } finally {
        release?.();
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
}
