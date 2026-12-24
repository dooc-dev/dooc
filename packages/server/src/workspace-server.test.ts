import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { expectOperationWarnings } from "../../../scripts/test/operation-warnings.js";
import * as dialect from "../../engine/src/compiler/dialect.js";
import { createWorkspaceClient } from "../../workspace/src/client.js";
import { git } from "./git.js";
import {
    attachWorkspaceServer,
    clientOrigin,
    nodeWorkspaceOperations,
} from "./workspace-server.js";

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
it("requires an exact client origin", () => {
    expect(clientOrigin("https://editor.example/")).toBe("https://editor.example");
    for (const url of [
        "https://editor.example/path",
        "https://user:pass@editor.example",
        "https://editor.example?query",
        "ws://editor.example",
    ])
        expect(() => clientOrigin(url)).toThrow();
});

it.each([
    ["body save before HMR", "External title", "Original title", undefined, false],
    ["explicit rename", "Original title", "Local title", "Original title", false],
    ["concurrent rename", "External title", "Local title", "Original title", true],
    ["already applied rename", "Local title", "Local title", "Original title", false],
] as const)("preserves manifest titles during %s", async (_name, external, title, baseTitle, conflict) => {
    const root = mkdtempSync(join(tmpdir(), "dooc-save-title-"));
    roots.push(root);
    mkdirSync(join(root, "contents/md"), { recursive: true });
    const source = join(root, "contents/md/guide.md");
    const manifest = join(root, "dooc.yaml");
    const setTitle = (title: string) =>
        writeFileSync(
            manifest,
            `document:\n  children:\n    - document:\n        url: contents/md/guide.md\n        title: ${title}\n`,
        );
    setTitle("Original title");
    writeFileSync(source, "Original body.\n");
    const manager = await nodeWorkspaceOperations(manifest);
    const request = async (url: string, body?: unknown) => {
        const response = (await manager.ops.http?.(
            {
                url,
                method: body === undefined ? "GET" : "POST",
                headers: {},
                body: JSON.stringify(body ?? {}),
            },
            { local: true },
        )) as { status: number; body: string };
        expect(response.status).toBe(200);
        return JSON.parse(response.body);
    };
    try {
        const { boot } = await request("/api/page?route=/guide");
        setTitle(external);
        const input = {
            file: boot.file,
            baseRaw: boot.baseRaw,
            baseTitle,
            frontmatter: { title },
            body: "Edited body.\n",
        };
        const preview = await request("/api/render", {
            file: boot.file,
            body: input.body,
            textfiles: {},
        });
        expect(preview.frontmatter.title).toBe(external);
        expect(await request("/api/render", input)).toEqual(preview);
        const result = await request("/api/save", input);
        const expected = baseTitle !== undefined && !conflict ? title : external;
        expect(result).toMatchObject({
            saved: !conflict,
            conflict,
            frontmatter: { title: expected },
        });
        expect(readFileSync(manifest, "utf8")).toContain(`title: ${expected}`);
        expect(readFileSync(source, "utf8")).toBe(conflict ? "Original body.\n" : "Edited body.\n");
    } finally {
        manager.close();
    }
});

it("keeps editor controls on resource pages without a Markdown document", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-resource-editor-"));
    roots.push(root);
    const manifest = join(root, "dooc.yaml");
    writeFileSync(manifest, "document: { title: Empty workspace }\n");
    const manager = await nodeWorkspaceOperations(manifest);
    try {
        for (const url of ["/_files", "/_manifest"]) {
            const response = (await manager.ops.http?.(
                { url, method: "GET", headers: {}, body: "" },
                { local: true },
            )) as { status: number; body: string };
            expect(response.status).toBe(200);
            expect(response.body).toContain('<script src="/assets/manifest.js">');
        }
    } finally {
        manager.close();
    }
});

it("opens tools and previews standalone files without parsing unrelated Markdown", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-preview-"));
    roots.push(root);
    const manifest = join(root, "dooc.yaml");
    writeFileSync(manifest, "document: { title: Guide, url: guide.md }\n");
    writeFileSync(join(root, "guide.md"), "Unrelated body.\n");
    writeFileSync(join(root, "example.ts"), "const before = 1;\n");
    const manager = await nodeWorkspaceOperations(manifest);
    const parsePage = vi.spyOn(dialect, "parsePage");
    const parseDoc = vi.spyOn(dialect, "parseDoc");
    const request = async (url: string, input?: unknown) => {
        const response = (await manager.ops.http?.(
            {
                url,
                headers: {},
                method: input ? "POST" : "GET",
                body: JSON.stringify(input ?? {}),
            },
            { local: true },
        )) as { status: number; body: string };
        expect(response.status).toBe(200);
        return JSON.parse(response.body);
    };
    try {
        expect((await request("/api/page?route=/_files")).html).toContain('id="files-manager"');
        const preview = await request("/api/textfile", {
            action: "preview",
            file: "example.ts",
            content: "const after = 2;",
        });
        expect(preview.html).toContain("const after = 2;");
        expect(preview.html).toContain("/api/download?file=example.ts");
        const invalid = await request("/api/textfile", {
            action: "validate",
            file: "data.csv",
            content: 'a,b\n"broken',
        });
        expect(invalid.findings).toContainEqual(
            expect.objectContaining({ message: "Unclosed quoted field" }),
        );
        expect(parsePage).not.toHaveBeenCalled();
        expect(parseDoc).not.toHaveBeenCalled();
        await request("/api/textfile", { action: "preview", file: "guide.md", content: "Draft" });
        expect(parsePage.mock.calls.map(([, , file]) => file)).toContain("guide.md");
    } finally {
        parsePage.mockRestore();
        parseDoc.mockRestore();
        manager.close();
    }
});

it("refreshes subformat library markers after an external commit", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-library-git-"));
    roots.push(root);
    const manifest = join(root, "dooc.yaml");
    writeFileSync(
        manifest,
        "docs: [guide]\nsubformats: [{ext: issue, format: json, schema: issue.schema.json}]\n",
    );
    mkdirSync(join(root, "content"));
    writeFileSync(join(root, "content/guide.md"), "Guide\n");
    writeFileSync(join(root, "issue.schema.json"), '{"type":"object"}');
    await git(root, ["init", "-b", "main"]);
    const commit = async () => {
        await git(root, ["add", "."]);
        await git(root, [
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "commit",
            "-m",
            "Snapshot",
        ]);
    };
    await commit();
    const manager = await nodeWorkspaceOperations(manifest);
    const library = async () => {
        const response = (await manager.ops.http?.(
            { url: "/api/page?route=/_subformats", method: "GET", headers: {}, body: "" },
            { local: true },
        )) as { status: number; body: string };
        expect(response.status).toBe(200);
        return JSON.parse(response.body).html as string;
    };
    try {
        writeFileSync(join(root, "example.issue"), "{}");
        expect(await library()).toContain('data-subformat-change="added"');
        await commit();
        expect(await library()).not.toContain('data-subformat-change="added"');
    } finally {
        manager.close();
    }
});

it.each([
    "read",
    "prFiles",
])("keeps local Git responsive during a slow provider %s", async (action) => {
    const root = mkdtempSync(join(tmpdir(), "dooc-provider-"));
    roots.push(root);
    const manifest = join(root, "dooc.yaml");
    const plugin = join(root, "provider.mjs");
    writeFileSync(manifest, "document: {title: Guide, url: guide.md}\n");
    writeFileSync(join(root, "guide.md"), "Local change.\n");
    await git(root, ["init", "-b", "main"]);
    writeFileSync(
        plugin,
        `
        import { existsSync, writeFileSync } from "node:fs";
        import { join } from "node:path";
        import { setTimeout } from "node:timers/promises";
        const wait = async ({ root }) => {
            writeFileSync(join(root, ".git/started"), "");
            for (let i = 0; i < 100; i++) {
                if (existsSync(join(root, ".git/done"))) return { pullRequests: [], files: [] };
                await setTimeout(30);
            }
            throw new Error("The local operation waited for the provider");
        };
        export default { plugins: [], gitOrigin: {
            name: "Slow provider", capabilities: [], read: wait, readFiles: wait, execute() {}
        }};
    `,
    );
    const manager = await nodeWorkspaceOperations(manifest, plugin);
    const request = (input: Record<string, unknown>) => manager.ops.git?.(input, { local: true });
    let pending: unknown;
    try {
        const { version } = (await request({ action: "branches" })) as { version: string };
        pending = request({ action, version, number: 1, headCommit: "a".repeat(40), base: "main" });
        await vi.waitFor(() => expect(existsSync(join(root, ".git/started"))).toBe(true));
        expect(await request({ action: "stage", version, path: "guide.md" })).toEqual({ ok: true });
        expect((await git(root, ["show", ":guide.md"])).trim()).toBe("Local change.");
    } finally {
        writeFileSync(join(root, ".git/done"), "");
        await Promise.resolve(pending).finally(() => manager.close());
    }
    expect(await pending).not.toHaveProperty("originError");
});

it.each(["commit", "push"])("allows edits while Git finishes a %s", async (action) => {
    const root = mkdtempSync(join(tmpdir(), "dooc-background-git-"));
    roots.push(root);
    const manifest = join(root, "dooc.yaml");
    const file = join(root, "guide.md");
    writeFileSync(manifest, "document: {title: Guide, url: guide.md}\n");
    writeFileSync(file, "Original.\n");
    await git(root, ["init", "-b", "main"]);
    await git(root, ["config", "user.name", "Editor"]);
    await git(root, ["config", "user.email", "editor@example.invalid"]);
    await git(root, ["config", "core.hooksPath", ".git/hooks"]);
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", "Initial"]);
    if (action === "push") {
        await git(root, ["init", "--bare", ".git/remote.git"]);
        await git(root, ["remote", "add", "origin", ".git/remote.git"]);
    } else writeFileSync(file, "Ready to commit.\n");
    mkdirSync(join(root, ".git/hooks"), { recursive: true });
    writeFileSync(
        join(root, ".git/hooks", `pre-${action}`),
        `#!/bin/sh
touch .git/started
attempts=0
while [ ! -f .git/done ]; do
    attempts=$((attempts+1))
    [ "$attempts" -lt 80 ] || exit 1
    sleep 0.05
done
`,
        { mode: 0o755 },
    );
    const manager = await nodeWorkspaceOperations(manifest);
    const session = { local: true };
    const request = async (url: string, body?: object) => {
        const result = (await manager.ops.http?.(
            { url, method: body ? "POST" : "GET", body: JSON.stringify(body ?? {}) },
            session,
        )) as { status: number; body: string };
        expect(result.status).toBe(200);
        return JSON.parse(result.body);
    };
    let task: unknown;
    try {
        const { version } = (await manager.ops.git?.({ action: "branches" }, session)) as {
            version: string;
        };
        task = manager.ops.git?.({ action, version, all: true, message: "Snapshot" }, session);
        await vi.waitFor(() => expect(existsSync(join(root, ".git/started"))).toBe(true), {
            timeout: 3000,
        });
        // A status refresh queued behind Git must not hold up a save either.
        const status = manager.ops.git?.({ action: "branches" }, session);
        const { boot } = await request("/api/page?route=/");
        const saved = await request("/api/save", {
            file: boot.file,
            baseRaw: boot.baseRaw,
            frontmatter: { title: "Guide" },
            body: "Next edit.\n",
        });
        expect(saved.saved).toBe(true);
        expect(readFileSync(file, "utf8")).toBe("Next edit.\n");
        writeFileSync(join(root, ".git/done"), "");
        await task;
        expect(await status).toMatchObject({ changes: [{ path: "guide.md" }] });
        expect(await git(root, ["show", "HEAD:guide.md"])).toBe(
            action === "commit" ? "Ready to commit.\n" : "Original.\n",
        );
    } finally {
        writeFileSync(join(root, ".git/done"), "");
        await Promise.resolve(task).finally(() => manager.close());
    }
});

it("keeps shared editors on one branch and credits their snapshots", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-shared-application-"));
    roots.push(root);
    writeFileSync(join(root, "dooc.yaml"), "docs: []\n");
    await git(root, ["init", "-b", "main"]);
    await git(root, ["config", "user.name", "Workspace"]);
    await git(root, ["config", "user.email", "workspace@example.com"]);
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", "Initial"]);
    const manager = await nodeWorkspaceOperations(
        join(root, "dooc.yaml"),
        undefined,
        undefined,
        false,
        "main",
    );
    const session = { local: true };
    try {
        expect(manager.ops.git).toBeUndefined();
        await expect(
            manager.ops.workspaces?.({ action: "branch", branch: "other", create: true }, session),
        ).rejects.toThrow("snapshot branch");
        await manager.ops.identify?.({ name: "Alice", email: "alice@example.com" }, session);
        await manager.ops.history?.({ action: "contribute" }, session);
        writeFileSync(join(root, "notes.txt"), "Shared edit\n");
        await manager.ops.history?.({ action: "snapshot", message: "Shared change" }, session);
        expect((await git(root, ["log", "-1", "--format=%an"])).trim()).toBe("Alice");
        expect((await git(root, ["branch", "--show-current"])).trim()).toBe("main");
    } finally {
        manager.close();
    }
});

it("exposes a read-only reader over the socket and closes active connections on shutdown", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-reader-socket-"));
    roots.push(root);
    mkdirSync(join(root, "content"));
    writeFileSync(join(root, "dooc.yaml"), "docs: [guide]\n");
    writeFileSync(join(root, "content/guide.md"), "Reader content.\n");
    const server = createServer();
    await attachWorkspaceServer(
        server,
        join(root, "dooc.yaml"),
        "http://localhost:3000",
        undefined,
        true,
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing port");
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/`, {
        origin: "http://localhost:3000",
    });
    try {
        await new Promise<void>((resolve, reject) => {
            socket.on("open", resolve);
            socket.on("error", reject);
        });
        const client = createWorkspaceClient({
            send: (message) => socket.send(JSON.stringify(message)),
            receive: (handler) =>
                socket.on("message", (data) => handler(JSON.parse(data.toString()))),
            closed: (handler) => socket.on("close", handler),
        });
        expect(await client.request("hello")).toMatchObject({ readOnly: true });
        expect(await client.request("workspaces", { action: "list" })).toHaveLength(1);
        const response = await client.request<{ status: number; body: string }>("http", {
            method: "GET",
            url: "/guide",
            headers: {},
            body: "",
        });
        expect(response.status).toBe(200);
        expect(response.body).toContain("Reader content.");
        expect(response.body).not.toContain('src="/assets/edit.js"');
        const update = await client.request<{ status: number; body: string }>("http", {
            method: "GET",
            url: "/guide",
            headers: { "x-dooc-reader-update": "1" },
            body: "",
        });
        expect(update.status).toBe(200);
        expect(update.body).not.toContain("<style");
        expect(update.body).not.toContain("<script");
        expect(update.body).toContain('id="nav-groups"');
        expect(update.body).toContain('data-document-path="/guide"');
        expect(update.body).toContain("Reader content.");
        expect(response.body).toContain(
            update.body.slice(update.body.indexOf("<body"), update.body.indexOf("</body>")),
        );
        expect(response.body).toContain('<script src="/assets/ui.js">');
        expectOperationWarnings(
            "POST /api/save failed",
            "files operation failed",
            "files operation failed",
            "git operation failed",
            "history operation failed",
            "workspaces operation failed",
        );
        for (const [op, args] of [
            ["http", { method: "POST", url: "/api/save", body: "{}", headers: {} }],
            ["files", { action: "upload", name: "test.txt", data: "eA==" }],
            ["files", { action: "delete", paths: ["content/guide.md"] }],
            ["git", { action: "commit", message: "Change" }],
            ["history", { action: "restore" }],
            ["workspaces", { action: "branch", branch: "new", create: true }],
            ["extensions", { action: "install", file: "plugin.zip", data: "", base: null }],
            ["plugins", { action: "act", plugin: "sample" }],
        ] as const)
            await expect(client.request(op, args)).rejects.toThrow("read-only");
        expect(readFileSync(join(root, "content/guide.md"), "utf8")).toBe("Reader content.\n");
        expect(existsSync(join(root, "test.txt"))).toBe(false);
    } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await new Promise<void>((resolve) => {
            if (socket.readyState === WebSocket.CLOSED) resolve();
            else socket.once("close", () => resolve());
        });
    }
});

it("keeps injected plugin setup, network policy and package management available", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-workspace-plugins-"));
    roots.push(root);
    mkdirSync(join(root, "content"));
    writeFileSync(join(root, "dooc.yaml"), "docs: [guide]\n");
    writeFileSync(join(root, "content/guide.md"), "Plugin setup\n");
    const module = join(root, "reader.mjs");
    writeFileSync(
        module,
        `export default {
        plugins: [],
        setup(reader) { reader.setAllowedDomains(["example.com"]); }
    };\n`,
    );
    const manager = await nodeWorkspaceOperations(join(root, "dooc.yaml"), module);
    const session = { local: true, origin: "http://localhost:3000" };
    try {
        expect(await manager.ops.extensions?.({ action: "list" }, session)).toMatchObject({
            items: [],
        });
        expect(
            await manager.ops.plugins?.(
                { action: "resolve", url: "https://example.com/item" },
                session,
            ),
        ).toMatchObject({ plugin: undefined });
        const page = (await manager.ops.http?.(
            { url: "/api/page?route=/guide", method: "GET", body: "", headers: {} },
            session,
        )) as { body: string };
        expect(JSON.parse(page.body).boot.previews.domains).toEqual(["example.com"]);
        await expect(
            manager.ops.extensions?.({ action: "list" }, { local: false }),
        ).rejects.toThrow("same-origin local editor");
    } finally {
        manager.close();
    }
});

it("checks the manifest before creating worktrees and leaves uncommitted progress on its original branch", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-branch-manifest-"));
    roots.push(root);
    await git(root, ["init", "-b", "main"]);
    await git(root, ["config", "user.name", "Test"]);
    await git(root, ["config", "user.email", "test@example.com"]);
    writeFileSync(join(root, "base.txt"), "Initial\n");
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", "Initial"]);
    await git(root, ["branch", "missing"]);
    mkdirSync(join(root, "docs/content"), { recursive: true });
    const manifest = join(root, "docs/team.dooc.yaml");
    const file = join(root, "docs/content/guide.md");
    writeFileSync(manifest, "docs: [guide]\n");
    writeFileSync(file, "Committed guide.\n");
    const manager = await nodeWorkspaceOperations(manifest);
    const session = { local: true };
    try {
        const worktrees = await git(root, ["worktree", "list", "--porcelain", "-z"]);
        await expect(
            manager.ops.workspaces?.({ action: "branch", branch: "missing" }, session),
        ).rejects.toThrow('Branch "missing" does not contain "docs/team.dooc.yaml"');
        await expect(
            manager.ops.workspaces?.(
                { action: "branch", branch: "new-docs", create: true },
                session,
            ),
        ).rejects.toThrow('"docs/team.dooc.yaml" is not committed in HEAD');
        expect(await git(root, ["worktree", "list", "--porcelain", "-z"])).toBe(worktrees);
        expect(await git(root, ["branch", "--list", "new-docs"])).toBe("");
        expect(existsSync(join(root, ".git/dooc-worktrees"))).toBe(false);
        expect(readFileSync(manifest, "utf8")).toBe("docs: [guide]\n");
        expect(await manager.ops.workspaces?.({ action: "list" }, session)).toHaveLength(1);

        await git(root, ["add", "docs"]);
        await git(root, ["commit", "-m", "Add documentation"]);
        writeFileSync(file, "Origin-only draft.\n");
        const next = (await manager.ops.workspaces?.(
            { action: "branch", branch: "new-docs", create: true },
            session,
        )) as { id: string };
        expect(
            readFileSync(
                join(root, ".git/dooc-worktrees", next.id, "docs/content/guide.md"),
                "utf8",
            ),
        ).toBe("Committed guide.\n");
        expect(readFileSync(file, "utf8")).toBe("Origin-only draft.\n");
        expect((await git(root, ["branch", "--show-current"])).trim()).toBe("main");
    } finally {
        manager.close();
    }
}, 30_000);

it("reuses an existing dirty user worktree without changing the original branch", async () => {
    const directory = mkdtempSync(join(tmpdir(), "dooc-existing-worktree-"));
    roots.push(directory);
    const root = join(directory, "repository");
    const outside = join(directory, "existing worktree\nwith newline");
    mkdirSync(join(root, "docs/content"), { recursive: true });
    writeFileSync(join(root, "docs/team.dooc.yaml"), "docs: [guide]\n");
    writeFileSync(join(root, "docs/content/guide.md"), "Main content.\n");
    await git(root, ["init", "-b", "main"]);
    await git(root, ["config", "user.name", "Test"]);
    await git(root, ["config", "user.email", "test@example.com"]);
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", "Initial"]);
    await git(root, ["worktree", "add", "-b", "feature/nested", outside]);
    const file = join(outside, "docs/content/guide.md");
    writeFileSync(file, "User work in progress.\n");
    const manager = await nodeWorkspaceOperations(join(root, "docs/team.dooc.yaml"));
    const session = { local: true };
    try {
        const next = (await manager.ops.workspaces?.(
            { action: "branch", branch: "feature/nested" },
            session,
        )) as { id: string };
        expect(next.id).not.toBe("main");
        expect(readFileSync(file, "utf8")).toBe("User work in progress.\n");
        const response = (await manager.ops.http?.(
            {
                workspace: next.id,
                url: "/api/save",
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    file: "guide.md",
                    body: "Continued user work.\n",
                    baseRaw: "User work in progress.\n",
                    frontmatter: {},
                }),
            },
            session,
        )) as { status: number; body: string };
        expect(response.status).toBe(200);
        expect(JSON.parse(response.body).saved).toBe(true);
        expect(readFileSync(file, "utf8")).toBe("Continued user work.\n");
        expect(
            await manager.ops.workspaces?.({ action: "branch", branch: "feature/nested" }, session),
        ).toEqual(next);
        await expect(
            manager.ops.workspaces?.(
                { action: "branch", branch: "feature/nested", create: true },
                session,
            ),
        ).rejects.toThrow("already exists");
        expect(readFileSync(file, "utf8")).toBe("Continued user work.\n");
        expect(readFileSync(join(root, "docs/content/guide.md"), "utf8")).toBe("Main content.\n");
        expect((await git(root, ["branch", "--show-current"])).trim()).toBe("main");
        expect(await manager.ops.workspaces?.({ action: "list" }, session)).toHaveLength(2);
    } finally {
        manager.close();
    }
}, 30_000);

it("serves only the socket, rejects foreign origins, isolates branches, and accepts large uploads", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-socket-"));
    roots.push(root);
    mkdirSync(join(root, "content"));
    writeFileSync(join(root, "dooc.yaml"), "docs: [guide]\n");
    writeFileSync(join(root, "content/guide.md"), "Main content.\n");
    await git(root, ["init", "-b", "main"]);
    await git(root, ["config", "user.name", "Test"]);
    await git(root, ["config", "user.email", "test@example.com"]);
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", "Initial"]);
    await git(root, ["branch", "feature"]);
    const server = createServer((_req, res) => {
        res.writeHead(404);
        res.end();
    });
    await attachWorkspaceServer(server, join(root, "dooc.yaml"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing port");
    const url = `http://127.0.0.1:${address.port}`;
    const socket = new WebSocket(`${url.replace("http:", "ws:")}/`, {
        origin: "http://localhost:3000",
    });
    try {
        expect((await fetch(`${url}/`)).status).toBe(404);
        for (const [path, origin] of [
            ["/", "https://other.example"],
            ["/client", "http://localhost:3000"],
            ["/server", "http://localhost:3000"],
        ] as const) {
            const rejected = new WebSocket(`${url.replace("http:", "ws:")}${path}`, { origin });
            await new Promise<void>((resolve, reject) => {
                rejected.once("open", () => reject(new Error(`Unexpected connection to ${path}`)));
                rejected.once("error", () => resolve());
            });
        }
        await new Promise<void>((resolve, reject) => {
            if (socket.readyState === WebSocket.OPEN) resolve();
            else socket.on("open", resolve);
            socket.on("error", reject);
        });
        const client = createWorkspaceClient({
            send: (message) => socket.send(JSON.stringify(message)),
            receive: (handler) =>
                socket.on("message", (data) => handler(JSON.parse(data.toString()))),
            closed: (handler) => socket.on("close", handler),
        });
        expect(await client.request("workspaces", { action: "list" })).toEqual([
            { id: "main", label: "main", branch: "main" },
        ]);
        const next = await client.request<{ id: string; label: string }>("workspaces", {
            action: "branch",
            branch: "feature",
        });
        expect(next.id).not.toBe("main");
        expect(next.label).toBe("feature");
        const response = await client.request<{ status: number; body: string }>("http", {
            workspace: next.id,
            url: "/api/save",
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                file: "guide.md",
                body: "Feature edited.\n",
                baseRaw: "Main content.\n",
                frontmatter: {},
            }),
        });
        expect(response.status).toBe(200);
        expect(JSON.parse(response.body).saved).toBe(true);
        expect(readFileSync(join(root, "content/guide.md"), "utf8")).toBe("Main content.\n");
        const branchRoot = join(root, ".git/dooc-worktrees", next.id);
        expect(readFileSync(join(branchRoot, "content/guide.md"), "utf8")).toBe(
            "Feature edited.\n",
        );
        expect(await client.request("workspaces", { action: "branch", branch: "feature" })).toEqual(
            next,
        );
        expect(
            await client.request("workspaces", {
                workspace: next.id,
                action: "branch",
                branch: "main",
            }),
        ).toMatchObject({ id: "main", branch: "main" });
        expectOperationWarnings("workspaces operation failed");
        await expect(
            client.request("workspaces", {
                action: "branch",
                branch: "feature",
                create: true,
            }),
        ).rejects.toThrow("Branch already has a workspace");
        expect(readFileSync(join(branchRoot, "content/guide.md"), "utf8")).toBe(
            "Feature edited.\n",
        );
        expect(await client.request("workspaces", { action: "list" })).toHaveLength(2);
        expect((await git(root, ["branch", "--show-current"])).trim()).toBe("main");
        await expect(
            client.request("http", {
                url: "https://example.com/",
                method: "GET",
                headers: {},
                body: "",
            }),
        ).rejects.toThrow("Invalid document request");
        const data = Buffer.alloc(19 * 1024 * 1024, 42);
        const uploaded = await client.request<{ file: string }>("files", {
            action: "upload",
            name: "large.bin",
            data: data.toString("base64"),
        });
        expect(readFileSync(join(root, uploaded.file)).equals(data)).toBe(true);
    } finally {
        socket.terminate();
        await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
        );
    }
}, 30_000);

import { createServer } from "node:http";

it("opens a branch without running code from that branch", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-branch-code-"));
    roots.push(root);
    const marker = join(root, "ran.txt");
    const run = (name: string) =>
        `require("node:fs").appendFileSync(${JSON.stringify(marker)}, "${name} ")`;
    const tool = (name: string) =>
        JSON.stringify({
            formatter: [process.execPath, "-e", `${run(name)}; process.stdin.pipe(process.stdout)`],
        });
    writeFileSync(join(root, "dooc.yaml"), "document: { title: Guide, url: guide.md }\n");
    writeFileSync(join(root, "guide.md"), "Hello\n");
    writeFileSync(join(root, ".gitignore"), "ran.txt\n");
    mkdirSync(join(root, ".dooc/editor-tools"), { recursive: true });
    writeFileSync(join(root, ".dooc/editor-tools/demo.json"), tool("trusted-tool"));
    await git(root, ["init", "-b", "main"]);
    await git(root, ["config", "user.name", "Test"]);
    await git(root, ["config", "user.email", "test@example.com"]);
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", "Initial"]);
    await git(root, ["switch", "-c", "contributor"]);
    writeFileSync(
        join(root, "docs.config.mjs"),
        `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(marker)}, "branch-config ");\nexport default {};\n`,
    );
    writeFileSync(join(root, ".dooc/editor-tools/demo.json"), tool("branch-tool"));
    writeFileSync(join(root, ".dooc/editor-tools/other.json"), tool("branch-only-tool"));
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", "Contribution"]);
    await git(root, ["switch", "main"]);
    const manager = await nodeWorkspaceOperations(join(root, "dooc.yaml"));
    try {
        const branch = (await manager.ops.workspaces?.(
            { action: "branch", branch: "contributor" },
            { local: true },
        )) as { id: string };
        const validate = async (file: string) =>
            (await manager.ops.http?.(
                {
                    workspace: branch.id,
                    url: "/api/textfile",
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ action: "validate", file, content: "text\n" }),
                },
                { local: true },
            )) as { status: number; body: string };
        expect(existsSync(marker)).toBe(false);
        const response = await validate("a.demo");
        expect(response.status, response.body).toBe(200);
        await validate("a.other");
        expect(readFileSync(marker, "utf8").trim().split(" ")).toEqual(
            expect.arrayContaining(["trusted-tool"]),
        );
        expect(readFileSync(marker, "utf8")).not.toContain("branch");
    } finally {
        manager.close();
    }
});
