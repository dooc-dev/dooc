import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkSite } from "../../dist/engine/compiler/check.js";
import { compileSite, createCompiler } from "../../dist/engine/compiler/compile.js";
import { exportEntries } from "../../dist/engine/compiler/export.js";
import { filesSnapshot } from "../../dist/engine/compiler/files.js";
import { resourceIndex } from "../../dist/engine/compiler/resource-index.js";
import { zip } from "../../dist/engine/compiler/zip.js";
import { applicationRequest } from "../../dist/frontend/application-request.js";
import { createMcpOperations } from "../../dist/frontend/mcp-operations.js";
import { applicationHtml } from "../../dist/server/application-html.js";
import { buildBundle } from "../../dist/server/build.js";
import { createGitHandler } from "../../dist/server/git.js";
import { clientAssets } from "../../dist/server/static-client.js";
import { createNodeDocumentApplication } from "../../dist/server/workspace-server.js";
import { initDevRepository } from "../dev-workspace.ts";
import { engineWorkloads } from "./engine-workloads.mjs";

function outlineTrial(temp) {
    const root = join(temp, "outline");
    mkdirSync(join(root, "content"), { recursive: true });
    const ids = Array.from({ length: 48 }, (_, i) => `chapter-${i}`);
    for (const [i, id] of ids.entries()) {
        const body = Array.from(
            { length: 10 },
            (_, index) =>
                `Section ${index} with a **bold** value. [First](content/chapter-0.md#first)\n`,
        ).join("\n");
        writeFileSync(
            join(root, "content", `${id}.md`),
            `# ${i ? `Topic ${i}` : "First"}\n\n${body}`,
        );
    }
    const compiler = createCompiler(root);
    return async (time) => {
        ids.reverse();
        writeFileSync(join(root, "dooc.yaml"), ids.map((id) => `- ${id}\n`).join(""));
        const site = await time("outline-edit", () => compiler.compile());
        assert.deepEqual(site.errors, []);
        assert.deepEqual(
            site.docs.map(({ id }) => id),
            ids,
        );
    };
}

export async function nodeTrials(temp, trials, time, selected) {
    const root = join(temp, "handbook");
    const project = join(temp, "project");
    const repository = join(temp, "git");
    const has = (...ids) => ids.some((id) => selected.has(id));
    let git;
    if (has("index-git", "git-status")) {
        cpSync(root, repository, { recursive: true });
        initDevRepository(repository);
        if (has("git-status")) git = createGitHandler(repository, () => undefined);
    }
    const compiler = has("recompile") && createCompiler(root);
    const mcp = has("mcp-search") && createMcpOperations(root);
    const drafts = has("draft", "feature-board") && createCompiler(root);
    const file = "dooc-docs/contents/md/workspaces.md";
    const raw = has("draft") && readFileSync(join(root, file), "utf8");
    const bytes = {};
    const operations = engineWorkloads(selected);
    if (has("outline-edit")) operations.push(outlineTrial(temp));
    for (let i = 0; i < trials; i++) {
        for (const measure of operations) await measure(time);
        if (has("cli-version")) {
            const version = await time("cli-version", () =>
                execFileSync(process.execPath, ["dist/server/cli.js", "--version"], {
                    encoding: "utf8",
                }),
            );
            assert.equal(version.trim(), JSON.parse(readFileSync("package.json", "utf8")).version);
        }
        const site =
            has("compile", "draft", "feature-board") &&
            (await time("compile", () => compileSite(root)));
        if (site) assert.deepEqual(site.errors, []);
        if (compiler) {
            const warm = await time("recompile", () => compiler.compile());
            assert.deepEqual(warm.errors, []);
        }
        if (mcp) {
            const matches = await time("mcp-search", () => mcp.search_docs({ query: "workspace" }));
            assert.ok(matches.length > 0 && matches.some((row) => /workspace/i.test(row.snippet)));
        }
        if (has("draft")) {
            const { id } = site.docs.find((doc) => doc.file === file);
            const draft = { id, raw: `${raw}\n\nTrial ${i}.\n` };
            const preview = await time("draft", () => drafts.compile(new Set([id]), draft));
            assert.deepEqual(preview.errors, []);
            assert.equal(preview.sources.get(file).raw, draft.raw);
        }
        if (has("feature-board")) {
            const board = site.docs.find((doc) => doc.subformat?.ext === "feature");
            const selected = await time("feature-board", () => drafts.compile(new Set([board.id])));
            assert.deepEqual(selected.errors, []);
            const records = selected.docs.find((doc) => doc.id === board.id).subformat.records;
            assert.ok(records.length > 0 && records.length === board.subformat.records.length);
        }
        if (has("files", "index", "index-git")) {
            const snapshot = await time("files", () => filesSnapshot(root));
            const files = snapshot.files.map(({ path }) => path);
            assert.ok(files.includes(file));

            let index;
            if (has("index")) {
                index = await time("index", () => resourceIndex(root, files));
                assert.deepEqual(index.errors, []);
            }
            if (has("index-git")) {
                const tracked = await time("index-git", () => resourceIndex(repository, files));
                assert.deepEqual(tracked.errors, []);
                if (index) assert.deepEqual(tracked.files, index.files);
            }
        }
        if (git) {
            const status = await time("git-status", () => git({ action: "read" }));
            assert.equal(status.branch, "main");
            assert.deepEqual(status.changes, []);
        }
        if (has("editor-issues")) {
            const app = createNodeDocumentApplication(root);
            const issues = await time("editor-issues", () =>
                applicationRequest(app, "edit", {
                    method: "GET",
                    url: "/api/editor-issues",
                    body: "",
                    headers: {},
                }),
            );
            assert.equal(issues.status, 200);
            assert.deepEqual(JSON.parse(issues.body), {});
        }
        if (has("check-render")) {
            const render = await time("check-render", () => checkSite(root, { only: ["render"] }));
            assert.equal(render.exitCode, 0, JSON.stringify(render.diagnostics));
        }
        if (has("check-all")) {
            const check = await time("check-all", () => checkSite(root));
            assert.equal(check.exitCode, 0, JSON.stringify(check.diagnostics));
        }
        if (has("export", "zip")) {
            const entries = await time("export", () => exportEntries(root));
            assert.ok(entries.some((entry) => entry.name === file));
            bytes.export = entries.reduce((total, entry) => total + entry.data.length, 0);
            if (has("zip")) {
                const archive = await time("zip", () => zip(entries));
                assert.equal(archive.toString("ascii", 0, 2), "PK");
                bytes.zip = archive.length;
            }
        }
        if (has("publish-html")) {
            const publication = await time("publish-html", () =>
                buildBundle(project, { format: "html" }),
            );
            assert.ok(publication.docs && publication.data.includes("Atlas"));
            bytes["publish-html"] = Buffer.byteLength(publication.data);
        }
        if (has("editor-html")) {
            const editor = await time("editor-html", async () =>
                applicationHtml(await clientAssets(undefined, { mcp: true }), "editor"),
            );
            assert.ok(editor.includes("dooc-application-files"));
            bytes["editor-html"] = Buffer.byteLength(editor);
        }
        console.log(i === 0 ? "Node warm-up complete" : `Node trial ${i} complete`);
    }
    return bytes;
}
