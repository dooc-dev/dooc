import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkViewerSize } from "./interactive-preview.mjs";

export async function testInlineRules(page, root, start, open) {
    const project = join(root, "inline-rules");
    mkdirSync(project);
    writeFileSync(join(project, "dooc.yaml"), "document:\n  title: Rules\n  url: home.md\n");
    writeFileSync(join(project, "points.csv"), "lat,lon\n1,2\n");
    writeFileSync(join(project, "other.csv"), "a,b\n1,2\n");
    const api = "openapi: 3.1.0\ninfo: {title: Both, version: '1'}\nservices: {web: {}}";
    writeFileSync(
        join(project, "home.md"),
        [
            "# Rules",
            "```yaml\nservices: {web: {}}\n```",
            "```yaml\nproject: notes\n```",
            `\`\`\`yaml\n${api}\n\`\`\``,
            "![](points.csv)",
            "![](other.csv)",
            "![Claimed](https://claimed.example.com/a/b)",
            "![Free](https://free.example.com/a)",
        ].join("\n\n"),
    );
    const built = join(root, "inline-rule-viewer");
    mkdirSync(built);
    writeFileSync(
        join(built, "package.json"),
        JSON.stringify({
            name: "rule-viewer",
            version: "1.0.0",
            type: "module",
            main: "viewer.js",
            dooc: {
                fileViewer: true,
                inline: {
                    label: "Compose view",
                    formats: ["yaml", "csv"],
                    icon: "icon.svg",
                },
                domains: ["claimed.example.com"],
            },
        }),
    );
    writeFileSync(
        join(built, "icon.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"/></svg>',
    );
    writeFileSync(
        join(built, "viewer.js"),
        `export default class extends HTMLElement {
            static async matches(file) {
                const text = await file.text();
                return file.name.endsWith(".csv") ? text.startsWith("lat,lon") : /^services:/m.test(text);
            }
            async connectedCallback() {
                this.textContent = this.url
                    ? "url " + this.url.hostname
                    : "view " + this.file.name + ":" + (await this.file.text()).trim();
            }
        }`,
    );
    const archive = join(root, "rule-viewer.zip");
    execFileSync(process.execPath, ["dist/server/cli.js", "plugin", "pack", built, archive]);

    const url = await start("editor", "node", project);
    await open(page, url);
    const blocks = page.locator("article .codeblk");
    const [compose, plain, both] = [0, 1, 2].map((index) => blocks.nth(index));
    const toggle = (host, name = "Compose view") => host.getByRole("button", { name, exact: true });
    const csv = (file) => page.locator(`dooc-file-view[data-file="${file}"]`).locator("..");
    await csv("points.csv").locator("td").first().waitFor();
    assert.equal(await toggle(page.locator("article")).count(), 0);

    const manager = await page.context().newPage();
    await open(manager, url);
    await manager.locator("#nav-extensions a").click();
    const panel = manager.getByRole("region", { name: "File viewers" });
    await panel.waitFor();
    await manager.locator('input[type=file][accept=".zip,application/zip"]').setInputFiles({
        name: "rule-viewer.zip",
        mimeType: "application/zip",
        buffer: readFileSync(archive),
    });
    await manager.getByRole("dialog").getByRole("button", { name: "Install", exact: true }).click();
    const row = panel.locator('[data-viewer-name="rule-viewer"]');
    await row.getByText(/\.yaml, \.csv › Compose view.*claimed\.example\.com/).waitFor();

    // Matching content opens immediately. Unmatched source keeps its regular view.
    await toggle(compose).waitFor();
    await toggle(both).waitFor();
    assert.equal(await toggle(plain).count(), 0);
    assert.equal(await plain.locator("pre").isVisible(), true);
    assert.equal(await toggle(compose).innerText(), "Compose view");
    assert.equal(await toggle(compose).locator(".inline-rule-icon").count(), 1);
    await compose.getByText("view inline.yaml:services: {web: {}}", { exact: true }).waitFor();
    assert.equal(await compose.locator("pre").isVisible(), false);
    assert.equal(await toggle(compose).getAttribute("aria-pressed"), "true");
    await toggle(compose).click();
    assert.equal(await compose.locator("pre").isVisible(), true);
    assert.equal(await compose.locator(".inline-view").count(), 0);

    // Bundled and installed rules share one view.
    await both.getByText(/^view inline\.yaml/).waitFor();
    const checkApi = await checkViewerSize(both);
    await toggle(both, "OpenAPI viewer").click();
    await both.locator("iframe.openapi-frame").waitFor();
    await checkApi();
    assert.equal(await both.locator(".inline-view").count(), 1);
    assert.equal(await toggle(both).getAttribute("aria-pressed"), "false");
    await toggle(both).click();
    await both.getByText(/^view inline\.yaml/).waitFor();
    await checkApi();
    assert.equal(await both.locator("iframe").count(), 0);
    assert.equal(await toggle(both, "OpenAPI viewer").getAttribute("aria-pressed"), "false");

    // Formats without a code header use the preview's corner tools.
    const points = csv("points.csv");
    await points.getByText("view points.csv:lat,lon 1,2").waitFor();
    assert.equal(await points.locator("dooc-file-view").isVisible(), false);
    const checkTable = await checkViewerSize(points);
    await toggle(points, "CSV").click();
    await points.locator("td").first().waitFor();
    await checkTable();
    await toggle(points).click();
    await points.getByText("view points.csv:lat,lon 1,2").waitFor();
    await checkTable();
    assert.equal(await toggle(csv("other.csv")).count(), 0);
    writeFileSync(join(project, "points.csv"), "lat,lon\n5,6\n");
    // Edits re-evaluate the content predicate and return to the fallback when needed.
    await points.getByText("view points.csv:lat,lon 5,6").waitFor();
    writeFileSync(join(project, "points.csv"), "x,y\n5,6\n");
    await points.locator("td").first().waitFor();
    assert.equal(await toggle(points).count(), 0);

    const claimed = page.locator('[data-embed-url="https://claimed.example.com/a/b"]');
    const free = page.locator('[data-embed-url="https://free.example.com/a"]');
    await claimed.getByText("url claimed.example.com", { exact: true }).waitFor();
    await free.getByRole("link", { name: "Free", exact: true }).waitFor();
    const assign = async (domain, viewer) => {
        await panel.getByRole("textbox", { name: "Domain" }).fill(domain);
        await panel.getByRole("combobox", { name: "URL viewer" }).selectOption(viewer);
        await panel.getByRole("button", { name: "Apply domain" }).click();
    };
    await assign("free.example.com", "rule-viewer");
    await free.getByText("url free.example.com", { exact: true }).waitFor();
    await assign("claimed.example.com", "");
    await claimed.getByRole("link", { name: "Claimed", exact: true }).waitFor();

    await row.getByRole("button", { name: "Disable" }).click();
    await free.getByRole("link", { name: "Free", exact: true }).waitFor();
    await toggle(compose).waitFor({ state: "detached" });
    await both.locator("iframe.openapi-frame").waitFor();
    assert.equal(await both.locator(".inline-view").count(), 1);
    assert.equal(await both.locator("pre").isVisible(), false);
    assert.equal(await toggle(both, "OpenAPI viewer").count(), 1);
    await manager.close();
}
