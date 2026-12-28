import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { normalizeDrawioSvg } from "../../dist/engine/compiler/drawio.js";
import { figureSrcdoc } from "../../dist/engine/core/figure-frame.js";
import { parseHtml, parseSvg } from "../../dist/engine/core/figure-markup.js";
import { buildBundle } from "../../dist/server/build.js";
import {
    applications,
    browserTest,
    editorTests,
    inject,
    open,
    root,
    start,
    urls,
} from "./browser-fixture.mjs";
import { toggleSplitView } from "./editor-layout.mjs";
import { primaryArticle } from "./reading-surface.mjs";

const luminance = (color) => {
    const channels = color
        .match(/[\d.]+/g)
        .slice(0, 3)
        .map((value) => {
            const channel = Number(value) / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
};

const textContrast = (text, surface) => {
    const foreground = luminance(text);
    const background = luminance(surface);
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
};

browserTest(
    "Figure labels remain readable with an explicit theme opposite to the system",
    async (page) => {
        const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
        const errors = [];
        const note = "dooc-docs/contents/html/note.html";
        const delivery = "sample/dooc-sample-project/contents/html/delivery.html";
        const drawing = "dooc-docs/contents/svg/hosting.drawio.svg";
        const hosting = normalizeDrawioSvg("hosting", source(drawing));
        const samples = [
            [parseHtml(note, source(note), errors), ".badge", ".release-note"],
            [parseHtml(delivery, source(delivery), errors), ".done", ".done"],
            [parseSvg(drawing, hosting.markup, errors), "text", "rect"],
        ];
        assert.deepEqual(errors, []);
        for (const theme of ["light", "dark"]) {
            await page.emulateMedia({ colorScheme: theme === "dark" ? "light" : "dark" });
            for (const [figure, label, surface] of samples) {
                await page.setContent(figureSrcdoc(figure, theme));
                const [text, background] = await page.evaluate(
                    ([label, surface]) => {
                        const svg = !!document.querySelector("svg[data-doc-figure]");
                        const style = (selector) =>
                            getComputedStyle(document.querySelector(selector));
                        return [
                            svg ? style(label).fill : style(label).color,
                            svg ? style(surface).fill : style(surface).backgroundColor,
                        ];
                    },
                    [label, surface],
                );
                const context = `${figure.title} in ${theme}: ${text} on ${background}`;
                if (figure.kind === "svg")
                    assert.equal(luminance(background) < 0.5, theme === "dark", context);
                assert(textContrast(text, background) >= 4.5, context);
            }
        }
    },
);

browserTest("HTML file pages include body margins and use a readable caption", async (page) => {
    const project = join(root, "gallery");
    const file = "contents/html/welcome.html";
    mkdirSync(join(project, "contents/html"), { recursive: true });
    writeFileSync(
        join(project, file),
        readFileSync(new URL(`../../sample/dooc-sample-urls/${file}`, import.meta.url)),
    );
    writeFileSync(
        join(project, "dooc.yaml"),
        `document:
  title: Gallery
  children:
    - document: { title: Welcome, url: ${file} }
`,
    );
    await page.goto(await start("reader", "node", project));
    await page
        .locator("#nav-docs a")
        .filter({ hasText: /^Welcome$/ })
        .click();
    const iframe = page.locator('main iframe[data-doc-figure-frame="html"]');
    const frame = await (await iframe.elementHandle()).contentFrame();
    await frame.locator("main p:last-child").waitFor();
    assert.equal(await page.locator("main figcaption").innerText(), file);
    for (const width of [1440, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: width === 390 ? "dark" : "light" });
        await frame.waitForFunction(() => {
            const end = document.querySelector("main p:last-child").getBoundingClientRect().bottom;
            const height = document.documentElement.getBoundingClientRect().height;
            return end <= innerHeight && Math.abs(height - innerHeight) <= 1;
        });
    }
});

browserTest("Website iframe text remains readable across light and dark themes", async (page) => {
    const html = readFileSync(new URL("../fixtures/iframe.html", import.meta.url));
    const website = createHttpServer((_req, res) => {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
    });
    await new Promise((resolve, reject) => {
        website.once("error", reject);
        website.listen(0, "127.0.0.1", resolve);
    });
    applications.push({ close: () => new Promise((resolve) => website.close(resolve)) });
    const project = join(root, "iframe-themes");
    mkdirSync(project);
    writeFileSync(
        join(project, "dooc.yaml"),
        `document:
  title: Handbook
  children:
    - document: { title: Website, url: "http://127.0.0.1:${website.address().port}/" }
`,
    );
    for (const product of ["editor", "reader"]) {
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.goto(await start(product, "node", project));
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Website$/ })
            .click();
        const iframe = page.locator("main iframe.document-web-frame");
        const frame = await (await iframe.elementHandle()).contentFrame();
        await frame.getByRole("heading", { name: "Iframe test page" }).waitFor();
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            for (const colorScheme of ["light", "dark", "light"]) {
                await page.emulateMedia({ colorScheme });
                await frame.waitForFunction(
                    (scheme) => matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
                    colorScheme,
                );
                const colors = await frame.evaluate(() => ({
                    text: getComputedStyle(document.querySelector("p")).color,
                    background: getComputedStyle(document.documentElement).backgroundColor,
                }));
                assert.equal(colors.background, "rgba(0, 0, 0, 0)");
                const contrast = textContrast(
                    colors.text,
                    await iframe.evaluate((element) => getComputedStyle(element).backgroundColor),
                );
                assert(
                    contrast >= 4.5,
                    `${product} at ${width}px in ${colorScheme}: iframe text contrast ${contrast.toFixed(2)}`,
                );
            }
        }
    }
});

browserTest(
    "Canvas and sidebar follow the active preview theme without recoloring the editor",
    async (page) => {
        await page.emulateMedia({ colorScheme: "light" });
        await open(page, urls.editor);
        const choose = async (theme) => {
            await page.locator("#sidebar-theme").click();
            await page.locator(`#theme-picker [data-value="${theme}"]`).click();
        };
        const check = async (theme, editor = "light") => {
            const colors = await page.evaluate(() => {
                const style = (selector) => getComputedStyle(document.querySelector(selector));
                return {
                    canvas: style("main").backgroundColor,
                    pane: style(".preview-pane.active").backgroundColor,
                    scheme: style("main").colorScheme,
                    sidebar: style("#sidebar").colorScheme,
                    editor: style("#panel").colorScheme,
                };
            });
            assert.equal(colors.canvas, colors.pane);
            assert.equal(colors.scheme, theme);
            assert.equal(colors.sidebar, theme);
            assert.equal(colors.editor, editor);
        };
        await choose("dark");
        await check("dark");
        await page.reload();
        await page.locator("#cm .cm-content").waitFor();
        await check("dark");
        await page.locator("#continuous-reading").click();
        assert.equal(
            await page
                .locator("#reading-layout-menu")
                .evaluate((menu) => getComputedStyle(menu).colorScheme),
            "dark",
        );
        await page.keyboard.press("Escape");
        await toggleSplitView(page);
        await page.locator("#preview-panes.split").waitFor();
        await choose("light");
        await check("light");
        await page.locator(".preview-pane:not(.active) article").first().click();
        await check("dark");
        await choose("auto");
        await check("light");
        await page.emulateMedia({ colorScheme: "dark" });
        await check("dark", "dark");
    },
);

browserTest("Mermaid diagrams keep each split pane's palette", async (page) => {
    await open(page, urls.editor);
    await toggleSplitView(page);
    const panes = page.locator("#preview-panes.split .preview-pane");
    await panes.nth(1).waitFor();
    await panes.evaluateAll((panes) => {
        panes.forEach((pane, index) => {
            pane.dataset.theme = index === 0 ? "light" : "dark";
            const diagram = document.createElement("div");
            diagram.className = "theme-test";
            diagram.dataset.mermaid = "pending";
            diagram.textContent = "graph TD\n A[First] --> B[Second]";
            pane.prepend(diagram);
        });
    });
    const diagrams = panes.locator('.theme-test[data-mermaid="ready"] svg');
    await diagrams.nth(1).waitFor();
    const inspect = () =>
        diagrams.evaluateAll((svgs) =>
            svgs.map((svg) => ({
                id: svg.id,
                fill: getComputedStyle(svg.querySelector(".node rect")).fill,
            })),
        );
    const [light, dark] = await inspect();
    assert.notEqual(light.fill, dark.fill);
    await panes.first().evaluate((pane) => {
        pane.dataset.theme = "dark";
    });
    await page.waitForFunction((id) => {
        const svg = document.querySelector('.theme-test[data-mermaid="ready"] svg');
        return (
            svg &&
            svg.id !== id &&
            document.querySelectorAll('.theme-test[data-mermaid="ready"] svg').length === 2
        );
    }, light.id);
    const [updated, unchanged] = await inspect();
    assert.equal(updated.fill, dark.fill);
    assert.deepEqual(unchanged, dark);
});

for (const width of [1440, 820, 390]) {
    browserTest(`UI consistency at ${width}px`, async (page) => {
        await page.setViewportSize({ width, height: 1000 });
        await open(page, urls.editor);
        await inject(page, "ui-consistency");
        await page.evaluate(() => window.testUiConsistency());
    });
}

for (const product of ["editor", "reader"]) {
    browserTest(`Site logo follows the sidebar theme in ${product}`, async (page) => {
        await page.emulateMedia({ colorScheme: "dark" });
        await open(page, urls[product], product === "editor");
        const picker = page.locator("#sidebar-theme");
        for (const theme of ["light", "dark"]) {
            await page.emulateMedia({ colorScheme: theme === "light" ? "dark" : "light" });
            await picker.click();
            await page.locator(`#theme-picker [data-value="${theme}"]`).click();
            await page.waitForFunction(
                (theme) => document.getElementById("sidebar").dataset.theme === theme,
                theme,
            );
            const icon = await page.locator("#site-icon-slot").evaluate((slot) => {
                const visible = [...slot.querySelectorAll("img")].filter((image) =>
                    image.checkVisibility(),
                );
                return {
                    count: visible.length,
                    theme: visible[0]?.dataset.themeVariant,
                    svg: visible[0] && atob(visible[0].src.split(",")[1]),
                    backgroundTheme: getComputedStyle(document.getElementById("sidebar"))
                        .colorScheme,
                };
            });
            assert.equal(icon.count, 1);
            assert.equal(icon.theme, theme);
            assert.equal(icon.backgroundTheme, theme);
            assert.match(icon.svg, theme === "light" ? /stroke="#1a1e23"/ : /stroke="#FFFFFF"/);
        }
    });
}

for (const product of ["editor", "reader", "static"]) {
    browserTest(`Heading hierarchy and header controls (${product})`, async (page) => {
        const project = join(root, `headings-${product}`);
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            "system:\n  default_lang: eng\n  accent_color: '#19746b'\ndocument:\n  title: Guide\n  url: guide.md\n  children:\n    - document: { title: Plain, url: plain.md }\n",
        );
        const source = join(project, "guide.md");
        const translation = "# ガイド\r\n\r\n日本語の本文。\r\n";
        if (product === "editor") {
            mkdirSync(join(project, "locales/jpn"), { recursive: true });
            writeFileSync(join(project, "locales/jpn/guide.md"), translation);
        }
        const markdown =
            "# Parent\n\nParent body.\n\n## Child\n\nChild body.\n\n### Grandchild\n\nGrandchild body.\n\n## Sibling\n\nSibling body.\n\n# Next\n\n[Jump to grandchild](#grandchild) · [次のページ](plain.md)\n\n![Pixel](pixel.png)\n\n| Color | Value |\n| --- | --- |\n| Accent | green |\n\n```js\nconst color = 1;\n```\n";
        writeFileSync(source, markdown);
        writeFileSync(
            join(project, "pixel.png"),
            Buffer.from(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=",
                "base64",
            ),
        );
        writeFileSync(join(project, "plain.md"), "Plain body.\n");
        if (product === "static") {
            const file = join(root, "headings.html");
            writeFileSync(
                file,
                (await buildBundle(project, { format: "html", download: "easy" })).data,
            );
            await open(page, pathToFileURL(file).href, false);
        } else await open(page, await start(product, "node", project), product === "editor");
        const header = page.locator(product === "editor" ? ".pane-actions" : ".page-actions");
        const article = page.locator(primaryArticle);
        const fold = (id) => article.locator(`#${id} > .section-fold`);
        await header.locator(".toc-current").waitFor();
        const downloadPage = async (toolbar, format) => {
            await toolbar.getByRole("button", { name: "Download page" }).click();
            const dialog = page.getByRole("dialog", { name: "Download document" });
            await dialog.locator(".removal-tree input").first().waitFor();
            if (await dialog.getByRole("checkbox", { name: "Guide", exact: true }).isChecked()) {
                await dialog.getByRole("checkbox", { name: "Plain", exact: true }).uncheck();
            }
            const [download] = await Promise.all([
                page.waitForEvent("download"),
                dialog.getByRole("button", { name: format, exact: true }).click(),
            ]);
            await dialog.locator("[data-format][aria-busy]").waitFor({ state: "detached" });
            await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
            return download;
        };
        if (product !== "reader") {
            const trigger = header.getByRole("button", { name: "Download page" });
            await trigger.focus();
            await page.keyboard.press("Enter");
            const dialog = page.getByRole("dialog", { name: "Download document" });
            assert.equal(
                await dialog.getByRole("checkbox", { name: "Plain", exact: true }).isChecked(),
                true,
            );
            await dialog.getByLabel("Select all").uncheck();
            for (const name of ["HTML", "dooc ZIP"]) {
                assert.equal(
                    await dialog.getByRole("button", { name, exact: true }).isDisabled(),
                    true,
                );
            }
            await page.keyboard.press("Escape");
            await dialog.waitFor({ state: "hidden" });
            assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
            const download = await downloadPage(header, "dooc ZIP");
            assert.equal(download.suggestedFilename(), "guide.zip");
            assert.equal(
                new TextDecoder().decode(
                    unzipSync(readFileSync(await download.path()))["guide.md"],
                ),
                markdown,
            );
            await page.emulateMedia({ colorScheme: "light" });
            await header.evaluate((bar) => {
                (bar.closest(".preview-pane") ?? document.documentElement).dataset.theme = "dark";
            });
            const appearance = (doc) =>
                doc.locator(primaryArticle).evaluate((el) => {
                    const value = (selector, keys) => {
                        const style = getComputedStyle(el.querySelector(selector));
                        return keys.map((key) => style.getPropertyValue(key));
                    };
                    return [
                        getComputedStyle(el).maxWidth,
                        getComputedStyle(el).fontFamily,
                        value("h1", [
                            "font-size",
                            "font-weight",
                            "border-left-color",
                            "border-left-width",
                        ]),
                        value("h2", ["margin-top", "border-bottom-width"]),
                        value("p", ["line-height", "color"]),
                        value("th", ["background-color", "padding", "font-size"]),
                        value(".codeblk", ["border-left-color", "border-left-width"]),
                        value("pre", ["font-family", "background-color"]),
                    ];
                });
            const shown = await appearance(page);
            const html = await downloadPage(header, "HTML");
            assert.equal(html.suggestedFilename(), "guide.html");
            const saved = join(root, `download-${product}.html`);
            await html.saveAs(saved);
            const copy = await page.context().newPage();
            const network = [];
            await copy.route(/^https?:/, (route) => {
                network.push(route.request().url());
                return route.abort();
            });
            await copy.goto(pathToFileURL(saved).href);
            assert.ok(
                await copy.evaluate(
                    async () => (await document.fonts.load('12px "UDEV Gothic"')).length > 0,
                ),
            );
            assert.equal(await copy.title(), "Guide");
            assert.equal(await copy.locator("h1#parent").innerText(), "Parent");
            assert.match(
                await copy.getByRole("link", { name: "次のページ" }).getAttribute("href"),
                /^#download-page-/,
            );
            assert.equal(
                await copy.locator("img").evaluate((el) => el.complete && el.naturalWidth),
                1,
            );
            assert.equal(
                await copy
                    .locator("#sidebar, #panel, #sidebar-resize, #resize, #cm, .page-download")
                    .count(),
                0,
            );
            assert.equal(await copy.locator("html").getAttribute("data-theme"), "dark");
            for (const width of [1280, 375]) {
                await copy.setViewportSize({ width, height: 860 });
                assert.deepEqual(await appearance(copy), shown);
                const space = await copy.locator("main article:visible").evaluate((el) => {
                    const rect = el.getBoundingClientRect();
                    return {
                        left: rect.left,
                        right: document.documentElement.clientWidth - rect.right,
                        width: rect.width,
                        overflow: document.documentElement.scrollWidth - innerWidth,
                    };
                });
                assert.ok(
                    Math.abs(space.left - space.right) <= 1 &&
                        space.width > 300 &&
                        space.overflow <= 1,
                    JSON.stringify(space),
                );
            }
            assert.deepEqual(network, []);
            await copy.close();
        }
        for (const width of [1440, 820, 390, 320, 740]) {
            await page.setViewportSize({ width, height: width === 740 ? 390 : 844 });
            if (!(await page.locator("body.sidebar-closed").count()))
                await page.locator("#sidebar-toggle").click();
            const sidebar = await page.locator("#sidebar").evaluate((element) => ({
                top: element.getBoundingClientRect().top,
                bottom: element.getBoundingClientRect().bottom,
                height: innerHeight,
                overflow: element.scrollHeight - element.clientHeight,
                pageOverflow: document.documentElement.scrollHeight - innerHeight,
            }));
            assert.equal(sidebar.top, 0);
            assert.equal(sidebar.bottom, sidebar.height);
            assert.equal(sidebar.overflow, 0, "The sidebar frame must not scroll");
            assert.equal(sidebar.pageOverflow, 0, "Only the document and navigation tree scroll");
            await header.evaluate((element) => {
                element.parentElement.scrollTop = 300;
            });
            await page.evaluate(() => new Promise(requestAnimationFrame));
            assert.equal(
                await header.evaluate((element) =>
                    Math.round(
                        element.getBoundingClientRect().top -
                            element.parentElement.getBoundingClientRect().top,
                    ),
                ),
                product === "editor" ? 2 : 0,
                "The section picker stays at the top of its pane",
            );
            assert.equal(
                await header.evaluate((element) => {
                    const rect = element.getBoundingClientRect();
                    return [...element.querySelectorAll(".resource-download, .toc-current, .pbtn")]
                        .filter((control) => control.getClientRects().length)
                        .every((control) => {
                            const box = control.getBoundingClientRect();
                            return (
                                box.top >= rect.top &&
                                box.bottom <= rect.bottom + 1 &&
                                box.left >= rect.left &&
                                box.right <= rect.right + 1
                            );
                        });
                }),
                true,
                `Header controls share one row at ${width}px`,
            );
            await header.locator(".toc-current").click();
            await header.locator(".toc-options:popover-open").waitFor();
            await page.keyboard.press("End");
            assert.equal(await page.locator(":focus").getAttribute("data-toc-target"), "next");
            await page.keyboard.press("Escape");
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        if (await page.locator("body.sidebar-closed").count()) {
            await page.locator("#sidebar-toggle").press("Enter");
            await page.waitForFunction(() => !document.body.classList.contains("sidebar-closed"));
        }
        assert.deepEqual(
            await article.evaluate((element) =>
                ["next", "sibling", "grandchild"].map((id) => {
                    const style = getComputedStyle(element.querySelector(`#${id}`));
                    return [style.marginTop, style.borderLeftWidth];
                }),
            ),
            [
                ["40px", "3px"],
                ["32px", "0px"],
                ["24px", "0px"],
            ],
        );
        await fold("child").click();
        assert.equal(await article.locator("#grandchild").isVisible(), false);
        assert.equal(await article.locator("#sibling").isVisible(), true);
        await fold("parent").click();
        assert.equal(await article.locator("#sibling").isVisible(), false);
        assert.equal(await article.locator("#next").isVisible(), true);
        await fold("parent").click();
        assert.equal(await article.locator("#grandchild").isVisible(), false);
        assert.equal(await article.locator("#sibling").isVisible(), true);
        await fold("parent").click();
        await header.locator(".toc-current").click();
        await header.locator('[data-toc-target="grandchild"]').click();
        assert.equal(await fold("parent").getAttribute("aria-expanded"), "true");
        assert.equal(await fold("child").getAttribute("aria-expanded"), "true");
        assert.equal(await article.locator("#grandchild").isVisible(), true);
        await fold("parent").click();
        await article.getByRole("link", { name: "Jump to grandchild" }).click();
        await article.locator("#grandchild").waitFor();
        if (product === "editor") {
            const line = page.locator("#cm .cm-line").filter({ hasText: /^# Parent$/ });
            await line.locator(".cm-inline-fold").click();
            assert.equal(
                await page
                    .locator("#cm .cm-line")
                    .filter({ hasText: /^## Child$/ })
                    .count(),
                0,
            );
            assert.equal(
                await page
                    .locator("#cm .cm-line")
                    .filter({ hasText: /^## Sibling$/ })
                    .count(),
                0,
            );
            assert.equal(
                await page
                    .locator("#cm .cm-line")
                    .filter({ hasText: /^# Next$/ })
                    .count(),
                1,
            );
            await line.locator(".cm-inline-fold").click();
            await page
                .locator("#cm .cm-line")
                .filter({ hasText: /^### Grandchild$/ })
                .waitFor();
            await fold("parent").click();
            const editor = page.locator("#cm .cm-content");
            await editor.focus();
            await page.keyboard.press("Control+Home");
            await page.keyboard.press("ArrowDown");
            await page.keyboard.press("ArrowDown");
            await page.keyboard.insertText("Updated ");
            await page.waitForFunction(() =>
                document
                    .querySelector("main article")
                    ?.textContent.includes("Updated Parent body."),
            );
            assert.equal(await fold("parent").getAttribute("aria-expanded"), "false");
            assert.equal(
                await article.getByText("Updated Parent body.", { exact: true }).isVisible(),
                false,
            );
            await page.keyboard.press("Control+End");
            await page.keyboard.insertText("\n## Added\n\nAdded body.\n");
            await header.locator('[data-toc-target="added"]').waitFor({ state: "attached" });
            assert.equal(await header.locator(".page-controls").count(), 1);
            await page.keyboard.press("Control+s");
            await page.waitForFunction(
                () => document.getElementById("save").dataset.state === "saved",
            );
            await toggleSplitView(page);
            await page.waitForFunction(
                () => document.querySelectorAll(".pane-actions .page-controls").length === 2,
            );
            assert.equal(await page.locator(".pane-actions .toc-current").count(), 2);
            const panes = page.locator(".preview-pane");
            assert.equal(
                await panes.nth(0).locator("#parent .section-fold").getAttribute("aria-expanded"),
                "false",
            );
            assert.equal(
                await panes.nth(1).locator("#parent .section-fold").getAttribute("aria-expanded"),
                "true",
            );
            await toggleSplitView(page);
        } else assert.equal(readFileSync(source, "utf8"), markdown);
        await page
            .locator("#nav-groups a")
            .filter({ hasText: /^Plain$/ })
            .click();
        await article.getByText("Plain body.", { exact: true }).waitFor();
        assert.equal(await header.locator(".toc-current").count(), 0);
        assert.equal(await header.locator(".page-download").count(), product === "reader" ? 0 : 1);
        if (product !== "reader") {
            const html = await downloadPage(header, "HTML");
            assert.equal(html.suggestedFilename(), "plain.html");
            assert.match(readFileSync(await html.path(), "utf8"), /<p>Plain body\.<\/p>/);
        }
        await page.locator("#site-title").click();
        await header.locator(".toc-current").waitFor();
        assert.equal(await header.locator(".page-controls").count(), 1);
        assert.equal(await header.locator(".page-download").count(), product === "reader" ? 0 : 1);
        if (product === "editor") {
            const localized = new URL(page.url());
            localized.searchParams.set("lang", "jpn");
            await page.goto(localized.href);
            await article.getByText("日本語の本文。", { exact: true }).waitFor();
            const zip = await downloadPage(header, "dooc ZIP");
            assert.equal(
                new TextDecoder().decode(unzipSync(readFileSync(await zip.path()))["guide.md"]),
                translation,
            );
            const html = await downloadPage(header, "HTML");
            assert.match(readFileSync(await html.path(), "utf8"), /<p>日本語の本文。<\/p>/);
        }
    });
}

editorTests({ "line-wrapping": "testLineWrapping" });

browserTest(
    "Switching to English refreshes open controls without changing document text or filters",
    async (page) => {
        const project = join(root, "ui-language");
        mkdirSync(project);
        writeFileSync(
            join(project, "dooc.yaml"),
            "system: {default_lang: eng}\ndocument:\n  title: Example\n  url: home.md\n  children:\n    - document: {title: Next, url: next.md}\n",
        );
        const text = "\u65e5\u672c\u8a9e";
        writeFileSync(join(project, "home.md"), `# ${text}\n\n\`\`\`js\nconst n = 1;\n\`\`\`\n`);
        writeFileSync(join(project, "next.md"), "Next page.\n");
        const url = await start("editor", "node", project);
        await open(page, url);
        await page.locator("#gear > button").click();
        await page.locator("#opt-llm").check();
        await page.locator("#gear > button").click();
        const language = (code) => page.locator("#ui-language").selectOption(code, { force: true });
        const trigger = page.locator(".codeblk [data-resource-expand]").first();
        await trigger.click();
        const zoom = page.locator(".code-zoom [data-zoom=in]");
        await zoom.click();
        assert.equal(await page.locator("html").getAttribute("lang"), "ja");
        await language("eng");
        assert.equal(await zoom.getAttribute("title"), "Zoom in");
        assert.equal(await trigger.getAttribute("aria-label"), "Close");
        await trigger.click();
        assert.equal(await trigger.getAttribute("title"), "Expand code block");
        assert.equal(
            await page.locator("[data-nav-root-toggle]").getAttribute("title"),
            "Collapse",
        );
        assert.equal(await page.locator(".code-file-button").getAttribute("title"), "Create file");
        assert.equal(
            await page.locator(".llm-messages").getAttribute("aria-label"),
            "Conversation",
        );
        assert.ok((await page.locator("#cm .cm-content").innerText()).includes(text));

        await language("zho");
        await page.goto(new URL("/_format", url).href);
        const display = page.locator("[data-format-display]");
        await display.waitFor();
        assert.equal(await page.locator("html").getAttribute("lang"), "zh");
        await page.locator("[data-subformat-filters]").click();
        await page.locator("[data-filter-add]").click();
        const filter = page.locator("[data-filter-value]");
        await filter.fill("home.md");
        await language("eng");
        assert.equal(await filter.inputValue(), "home.md");
        assert.equal(await display.getAttribute("title"), "Display");
        assert.equal(await page.locator(".format-view-switch").getAttribute("aria-label"), "View");
        await page.reload();
        await display.waitFor();
        assert.equal(await page.locator("html").getAttribute("lang"), "en");
    },
    { locale: "ja-JP" },
);
