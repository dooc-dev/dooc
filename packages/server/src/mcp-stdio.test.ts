import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";

const roots: string[] = [];
const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
const fixture = () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-stdio-"));
    roots.push(root);
    mkdirSync(join(root, "content"));
    writeFileSync(join(root, "dooc.yaml"), "docs: [guide]\n");
    writeFileSync(join(root, "content/guide.md"), "Published text\n");
    return root;
};
afterEach(() => {
    vi.unstubAllEnvs();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const args = (product: string, root: string) => [
    "--import",
    import.meta.resolve("tsx"),
    cli,
    product,
    ...(product === "mcp" ? [] : ["--mcp-transport", "stdio", root]),
];
const request = (id: number, method: string, params?: unknown) =>
    JSON.stringify({ jsonrpc: "2.0", id, method, params });
const call = (id: number, name: string, args: unknown) =>
    request(id, "tools/call", { name, arguments: args });
const run = (
    product: string,
    root: string,
    input: string[],
    extra: string[] = [],
    command = args(product, root),
) =>
    execFileSync(process.execPath, [...command, ...extra], {
        cwd: root,
        input: `${input.join("\n")}\n`,
        encoding: "utf8",
        timeout: 15000,
        env: { ...process.env, NO_COLOR: "1" },
        stdio: ["pipe", "pipe", "pipe"],
    })
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));

it("serves only JSON-RPC on stdout and completes editor writes before subsequent reads", () => {
    const root = fixture();
    const responses = run("editor", root, [
        "{",
        "null",
        JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
        request(1, "initialize", { protocolVersion: "2024-11-05" }),
        request(2, "tools/list"),
        call(3, "write_file", { file: "note.txt", content: "Saved through stdio", base: null }),
        call(4, "read_file", { file: "note.txt" }),
    ]);
    expect(responses).toHaveLength(6);
    expect(responses[0]).toMatchObject({ error: { code: -32700 } });
    expect(responses[1]).toMatchObject({ error: { code: -32600 } });
    expect(responses[2]).toMatchObject({ id: 1, result: { protocolVersion: "2024-11-05" } });
    expect(responses[3].result.tools.map((tool: { name: string }) => tool.name)).toContain(
        "write_file",
    );
    expect(responses[4]).toMatchObject({ id: 3, result: { isError: false } });
    expect(JSON.parse(responses[5].result.content[0].text)).toMatchObject({
        content: "Saved through stdio",
    });
    expect(readFileSync(join(root, "note.txt"), "utf8")).toBe("Saved through stdio");
}, 20000);

it.each([
    "latest",
    "0.0.0",
])("serves reader publication %s and rejects mutation tools", (version) => {
    const root = fixture();
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
    git("init", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", "/dev/null");
    git("add", ".");
    git("commit", "-m", "First publication");
    writeFileSync(join(root, "content/guide.md"), "Latest publication\n");
    git("add", ".");
    git("commit", "-m", "Second publication");
    writeFileSync(join(root, "content/guide.md"), "Unpublished draft\n");
    const responses = run(
        "reader",
        root,
        [
            request(1, "tools/list"),
            call(2, "read_doc", { id: "guide" }),
            call(3, "write_file", { file: "note.txt", content: "Denied", base: null }),
            call(4, "build", { format: "html" }),
        ],
        ["--versions", version],
    );
    const names = responses[0].result.tools.map((tool: { name: string }) => tool.name);
    expect(names).toContain("read_doc");
    for (const name of ["write_file", "build", "git", "history"]) expect(names).not.toContain(name);
    expect(JSON.parse(responses[1].result.content[0].text)).toMatchObject({
        raw: version === "latest" ? "Latest publication\n" : "Published text\n",
    });
    for (const response of responses.slice(2))
        expect(response).toMatchObject({ error: { code: -32602 } });
    expect(readFileSync(join(root, "content/guide.md"), "utf8")).toBe("Unpublished draft\n");
}, 20000);

it("stops on SIGTERM while the stdio input remains open", async () => {
    const child = spawn(process.execPath, args("editor", fixture()), { stdio: "pipe" });
    const closed = once(child, "close");
    child.stderr.resume();
    try {
        const reply = once(child.stdout, "data");
        child.stdin.write(`${request(1, "ping")}\n`);
        expect(JSON.parse(String((await reply)[0]))).toMatchObject({ id: 1, result: {} });
        child.kill("SIGTERM");
        expect(await closed).toEqual([0, null]);
    } finally {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await closed;
    }
}, 20000);

it.each([
    "the current folder",
    "a folder path",
])("starts the editor without dooc.yaml in %s and creates it with the first document", (source) => {
    const root = mkdtempSync(join(tmpdir(), "dooc-stdio-"));
    roots.push(root);
    writeFileSync(join(root, "note.md"), "Existing note\n");
    const command = args("editor", root);
    if (source === "the current folder") command.pop();
    const discovery = [
        request(1, "initialize", { protocolVersion: "2024-11-05" }),
        request(2, "resources/list"),
        request(3, "skills/list"),
        call(4, "list_docs", {}),
        call(5, "read_file", { file: "note.md" }),
    ];
    const before = run("editor", root, discovery, [], command);
    expect(before).toHaveLength(5);
    for (const response of before) expect(response).not.toHaveProperty("error");
    expect(JSON.parse(before[3].result.content[0].text)).toMatchObject({ docs: [] });
    expect(JSON.parse(before[4].result.content[0].text)).toMatchObject({
        content: "Existing note\n",
    });
    expect(readdirSync(root)).toEqual(["note.md"]);

    const rejected = [call(1, "add_doc", { id: "Not valid", title: "Rejected" })];
    expect(run("editor", root, rejected, [], command)[0]).toMatchObject({
        result: { isError: true },
    });
    expect(readdirSync(root)).toEqual(["note.md"]);

    const added = [
        call(1, "add_doc", { id: "guide", title: "User guide" }),
        call(2, "list_docs", {}),
    ];
    const after = run("editor", root, added, [], command);
    expect(JSON.parse(after[1].result.content[0].text).docs).toContainEqual(
        expect.objectContaining({ file: "files/md/guide.md", title: "User guide" }),
    );
    expect(readFileSync(join(root, "dooc.yaml"), "utf8")).toContain("title: User guide");
}, 20000);

it("still requires a manifest for typos, named manifests and the reader", () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-stdio-"));
    roots.push(root);
    const start = (product: string, path: string) => () => run(product, path, [request(1, "ping")]);
    expect(start("reader", root)).toThrow("Specify an existing dooc.yaml");
    const missing = args("editor", join(root, "missing.dooc.yaml"));
    expect(() => run("editor", root, [], [], missing)).toThrow("Specify an existing dooc.yaml");
    writeFileSync(join(root, "team.dooc.yaml"), "docs: []\n");
    expect(start("editor", root)).toThrow("Specify an existing dooc.yaml");
}, 20000);

it("offers bundled skills through dooc mcp and lets project skills replace them", () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-stdio-"));
    roots.push(root);
    const _meta = {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {},
    };
    const uri = "skill://sync/SKILL.md";
    const input = [
        request(1, "server/discover", { _meta }),
        request(2, "skills/list", { _meta }),
        request(3, "resources/read", { _meta, uri }),
    ];
    const [discovered, listed, read] = run("mcp", root, input);
    expect(discovered.result.supportedVersions[0]).toBe("2026-07-28");
    const names = (response: typeof listed) =>
        response.result.skills.map(
            (skill: { frontmatter: { name: string } }) => skill.frontmatter.name,
        );
    expect(names(listed)).toEqual(expect.arrayContaining(["sync", "import", "struct"]));
    expect(read.result.contents[0].text).toContain("# Sync docs and code");
    expect(readdirSync(root)).toEqual([]);

    mkdirSync(join(root, "skills/sync"), { recursive: true });
    const own = "---\nname: sync\ndescription: Our workflow.\n---\nProject steps\n";
    writeFileSync(join(root, "skills/sync/SKILL.md"), own);
    writeFileSync(
        join(root, "dooc.yaml"),
        "system: { skills: [skills/sync/SKILL.md] }\ndocument: {}\n",
    );
    const [, replaced, project] = run("mcp", root, input);
    expect(names(replaced).filter((name: string) => name === "sync")).toHaveLength(1);
    expect(names(replaced)).toHaveLength(names(listed).length);
    expect(project.result.contents[0].text).toBe(own);
    // The product commands publish only what the manifest lists.
    expect(names(run("editor", root, input)[1])).toEqual(["sync"]);
}, 30000);

const codex = { name: "codex-mcp-client", title: "Codex", version: "0.180.0" };
const initialize = request(1, "initialize", { clientInfo: codex, protocolVersion: "2025-11-25" });
const codexHome = () => {
    const home = mkdtempSync(join(tmpdir(), "dooc-codex-"));
    roots.push(home);
    vi.stubEnv("HOME", home);
    vi.stubEnv("CODEX_HOME", undefined);
    vi.stubEnv("DOOC_CODEX_SKILLS", undefined);
    return home;
};

it("registers Codex shortcuts for bundled skills and reads project overrides through MCP", () => {
    const home = codexHome();
    const root = fixture();
    for (const name of ["sync", "internal"]) {
        mkdirSync(join(root, "skills", name), { recursive: true });
        writeFileSync(
            join(root, "skills", name, "SKILL.md"),
            `---\nname: ${name}\ndescription: Private workflow.\n---\nProject instructions\n`,
        );
    }
    writeFileSync(
        join(root, "dooc.yaml"),
        "system: { skills: [skills/sync/SKILL.md, skills/internal/SKILL.md] }\ndocument: {}\n",
    );
    const _meta = {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {},
        "io.modelcontextprotocol/clientInfo": codex,
    };
    const uri = "skill://sync/SKILL.md";
    const [discovered, read] = run("mcp", root, [
        request(1, "server/discover", { _meta }),
        call(2, "skills", { action: "read", uri }),
    ]);
    expect(discovered.result._meta["io.modelcontextprotocol/serverInfo"].name).toBe("dooc");
    expect(JSON.parse(read.result.content[0].text).contents[0].text).toContain(
        "Project instructions",
    );
    const folder = join(home, ".codex/skills/dooc-mcp");
    const names = ["sync", "struct", "import", "d2c", "c2d", "code-docs-diff"];
    expect(readdirSync(folder).sort()).toEqual(["dooc", ...names.map((n) => `dooc-${n}`)].sort());
    expect(readFileSync(join(folder, "dooc/SKILL.md"), "utf8")).toContain('"action":"list"');
    for (const name of names) {
        const skill = readFileSync(join(folder, `dooc-${name}/SKILL.md`), "utf8");
        expect(skill).toContain(`name: dooc-${name}\n`);
        expect(skill).toContain(`skill://${name}/SKILL.md`);
        expect(skill).not.toMatch(/Private workflow|Project instructions/);
    }
}, 20000);

it("keeps Codex files intact on restart and serves MCP with an unavailable skill directory", () => {
    const home = codexHome();
    const root = fixture();
    const custom = join(home, "custom");
    vi.stubEnv("CODEX_HOME", custom);
    const folder = join(custom, "skills/dooc-mcp");
    mkdirSync(folder, { recursive: true });
    symlinkSync(join(root, "content"), join(folder, "dooc"), "dir");
    run("mcp", root, [initialize]);
    const file = join(folder, "dooc-sync/SKILL.md");
    expect(readFileSync(file, "utf8")).toContain("skill://sync/SKILL.md");
    writeFileSync(file, "User edits");
    run("mcp", root, [initialize]);
    expect(readFileSync(file, "utf8")).toBe("User edits");

    symlinkSync(join(root, "content"), join(home, ".codex"), "dir");
    vi.stubEnv("CODEX_HOME", undefined);
    const [, tools] = run("mcp", root, [initialize, request(2, "tools/list")]);
    expect(tools.result.tools).toContainEqual(expect.objectContaining({ name: "skills" }));
    expect(readdirSync(join(root, "content"))).toEqual(["guide.md"]);
}, 30000);

it("limits registration to successful Codex discovery on dooc mcp and honors opt-out", () => {
    const home = codexHome();
    const root = fixture();
    const [invalid] = run("mcp", root, [
        request(1, "server/discover", { _meta: { "io.modelcontextprotocol/clientInfo": codex } }),
        request(2, "initialize", { clientInfo: { name: "other" } }),
        JSON.stringify({ jsonrpc: "2.0", method: "initialize", params: { clientInfo: codex } }),
        request(3, "tools/list", { clientInfo: codex }),
    ]);
    expect(invalid.error.code).toBe(-32602);
    run("editor", root, [initialize]);
    vi.stubEnv("DOOC_CODEX_SKILLS", "0");
    expect(run("mcp", root, [initialize])[0].result.serverInfo.name).toBe("dooc");
    expect(readdirSync(home)).toEqual([]);
}, 30000);
