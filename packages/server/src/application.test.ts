import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { expectOperationWarnings } from "../../../scripts/test/operation-warnings.js";
import { createWorkspaceClient } from "../../workspace/src/client.js";
import {
    bothApplicationsCommand,
    buildApplication,
    parseApplicationOptions,
    parseBothApplicationOptions,
    runApplication,
} from "./application.js";
import { splitApplication } from "./application-html.js";
import { git } from "./git.js";
import { prepareGitWorkspace } from "./git-workspace.js";
import * as mcp from "./mcp.js";
import { clientAssets } from "./static-client.js";
import { terminal } from "./terminal.js";

vi.mock("./static-client.js", async (original) => ({
    ...(await original<typeof import("./static-client.js")>()),
    clientAssets: vi.fn(
        async () =>
            new Map([
                [
                    "index.html",
                    Buffer.from(
                        '<html><body><script src="/assets/client.js"></script></body></html>',
                    ),
                ],
                ["assets/client.js", Buffer.from("Client")],
                ["assets/workspace-worker.js", Buffer.from("Worker")],
            ]),
    ),
}));
vi.mock("./git-workspace.js", () => ({ prepareGitWorkspace: vi.fn() }));
const roots: string[] = [];
afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const fixture = () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-application-"));
    roots.push(root);
    writeFileSync(join(root, "dooc.yaml"), "docs: []\n");
    return root;
};
const options = (...args: string[]) => {
    const result = parseApplicationOptions("editor", args);
    if (!result) throw new Error("Expected options");
    return result;
};

it("defaults reader publication to latest and validates launch and build selectors", () => {
    expect(parseApplicationOptions("reader", [])?.versions).toBe("latest");
    for (const prefix of [[], ["build"]])
        for (const selector of ["*.*.latest", "latest.*.*", ">=1.2.0 <2.0.0"])
            expect(
                parseApplicationOptions("reader", [...prefix, "--versions", selector])?.versions,
            ).toBe(selector);
    expect(() => parseApplicationOptions("reader", ["--versions", "latest*latest*latest"])).toThrow(
        "Invalid version",
    );
    expect(() => options("--versions", "latest")).toThrow("Unknown option");
});

it("limits Git draft previews to the default local interactive reader", () => {
    expect(parseBothApplicationOptions([])?.[1]?.previewGitDraft).toBe(true);
    expect(parseApplicationOptions("reader", ["run", "."])?.previewGitDraft).toBe(true);
    expect(parseApplicationOptions("reader", ["run"])?.previewGitDraft).toBe(true);
    for (const args of [
        ["build"],
        [".", "--versions", "latest"],
        [".", "--versions", "*"],
        [".", "--only", "server"],
        [".", "--only", "mcp"],
        [".", "--client-origin", "https://reader.example"],
        ["--repo", "https://git.example/docs.git"],
        ["--workspace-url", "wss://workspace.example/"],
    ])
        expect(parseApplicationOptions("reader", args)?.previewGitDraft).toBeFalsy();
    expect(parseApplicationOptions("reader", ["."], "launcher")?.previewGitDraft).toBeFalsy();
});

it.each([
    "editor",
    "reader",
] as const)("launches the %s CLI with an optional workspace", (product) => {
    expect(parseApplicationOptions(product, [])).toMatchObject({
        product,
        action: "run",
        project: undefined,
        port: 3000,
        client: true,
        server: false,
        mcp: false,
        serverWebMcp: false,
    });
    expect(parseApplicationOptions(product, ["run", "."])).toMatchObject({
        project: ".",
        client: true,
        server: true,
        mcp: false,
        serverWebMcp: product === "editor",
    });
    expect(
        parseApplicationOptions(product, [
            "docs/team.dooc.yaml",
            "--port",
            "4100",
            "--only",
            "client,server",
        ]),
    ).toMatchObject({
        project: "docs/team.dooc.yaml",
        port: 4100,
        origin: "http://localhost:4100",
        client: true,
        server: true,
        mcp: false,
    });
    expect(parseApplicationOptions(product, ["--help"])).toBeUndefined();
});

it("accepts comma-separated and repeated component selections", () => {
    expect(options("--only", "server")).toMatchObject({
        project: "dooc.yaml",
        client: false,
        server: true,
        mcp: false,
        port: 3000,
    });
    expect(options("--only", "client,server")).toEqual(
        options("--only", "server", "--only", "client"),
    );
    expect(options("--only", "web-mcp")).toMatchObject({
        client: true,
        server: false,
        mcp: false,
        browserMcp: true,
        serverWebMcp: false,
    });
    expect(options("--only", "server,web-mcp")).toMatchObject({ serverWebMcp: true, mcp: false });
    expect(options("--only", "web-mcp", "./guide")).toMatchObject({
        project: "./guide",
        serverWebMcp: true,
        mcp: false,
    });
    expect(options("--only", "server,web-mcp", "--shared", "main").serverWebMcp).toBe(false);
    expect(options("--only", "client")).toMatchObject({
        client: true,
        server: false,
        mcp: false,
        browserMcp: false,
    });
    expect(options("--shared", "main")).toMatchObject({
        project: "dooc.yaml",
        shared: "main",
        client: true,
        server: true,
        mcp: false,
    });
});

it.each([
    "editor",
    "reader",
] as const)("opens a local, cloned or remote workspace with %s", (product) => {
    for (const path of [
        "./handbook",
        "docs/team.dooc.yaml",
        "file:///docs/dooc.yaml",
        "./run",
        "node",
    ])
        expect(parseApplicationOptions(product, [path])?.project).toBe(path);
    expect(
        parseApplicationOptions(product, ["run", "--repo", "https://example.com/docs.git"])
            ?.project,
    ).toBe("dooc.yaml");
    expect(
        parseApplicationOptions(product, ["--repo", "https://example.com/docs.git", "handbook"]),
    ).toMatchObject({ project: "handbook", repo: "https://example.com/docs.git" });
    expect(
        parseApplicationOptions(product, ["--workspace-url", "https://workspace.example"]),
    ).toMatchObject({
        client: true,
        server: false,
        mcp: false,
        project: undefined,
        workspaceUrl: "wss://workspace.example/",
    });
    expect(() =>
        parseApplicationOptions(product, ["./docs", "--workspace-url", "ws://localhost:4000"]),
    ).toThrow("Choose");
});

it("keeps presence independent of the selected workspace", () => {
    const url = "wss://presence.example/presence";
    expect(options("--collab-url", url)).toMatchObject({
        project: undefined,
        workspaceUrl: undefined,
        collabUrl: url,
    });
    expect(
        options("--workspace-url", "wss://workspace.example", "--collab-url", url),
    ).toMatchObject({
        project: undefined,
        server: false,
        workspaceUrl: "wss://workspace.example/",
        collabUrl: url,
    });
});

it.each([
    "editor",
    "reader",
] as const)("rejects obsolete %s switches and runtime syntax", (product) => {
    for (const flag of [
        "--project",
        "--all",
        "--client",
        "--server",
        "--mcp",
        "--no-client",
        "--no-server",
        "--no-mcp",
        "--server-url",
    ])
        expect(() => parseApplicationOptions(product, [flag])).toThrow("Unknown option");
    for (const folder of ["node", "web", "run", "build"]) {
        expect(parseApplicationOptions(product, ["run", folder])?.project).toBe(folder);
        expect(() => parseApplicationOptions(product, ["build", folder])).toThrow();
    }
    expect(parseApplicationOptions(product, ["run"])).toEqual(parseApplicationOptions(product, []));
});

it.each([
    "editor",
    "reader",
] as const)("runs %s with parameters and no local workspace services", async (product) => {
    const flags = ["--port", "4200", "--viewers", "minimum"];
    const unbound = parseApplicationOptions(product, ["run", ...flags]);
    if (!unbound) throw new Error("Expected application options");
    expect(unbound).toEqual(parseApplicationOptions(product, flags, "launcher"));
    expect(unbound.project).toBeUndefined();
    expect(unbound.port).toBe(4200);
    const withSource = parseApplicationOptions(product, ["dooc.yaml"], "launcher");
    expect(withSource?.project).toBe("dooc.yaml");
    unbound.port = 0;
    const running = await runApplication(unbound);
    try {
        expect(clientAssets).toHaveBeenLastCalledWith(
            undefined,
            expect.objectContaining({
                readOnly: product === "reader",
                viewers: "minimum",
            }),
        );
        const address = running.server.address();
        if (!address || typeof address === "string") throw new Error("Missing address");
        const origin = `http://127.0.0.1:${address.port}`;
        expect((await fetch(origin, { redirect: "manual" })).status).toBe(200);
        for (const path of ["/client", "/mcp", "/server"])
            expect((await fetch(origin + path)).headers.get("content-type")).toContain("text/html");
        expect((await fetch(`${origin}/mcp`, { method: "POST" })).status).toBe(405);
        expect(running.mcpUrl).toBeUndefined();
    } finally {
        await running.close();
    }
    await expect(runApplication({ ...unbound, client: false })).rejects.toThrow("workspace folder");
    const launcher = parseApplicationOptions(product, ["--mcp-port", "4100"], "launcher");
    if (!launcher) throw new Error("Missing launcher options");
    await expect(runApplication(launcher)).rejects.toThrow("workspace folder");
});

it.each([
    "stdio",
    "http",
])("selects %s for native MCP through explicit and implicit run", (transport) => {
    for (const prefix of [[], ["run"]])
        expect(options(...prefix, "--mcp-transport", transport)).toMatchObject({
            client: false,
            server: false,
            mcp: true,
            project: "dooc.yaml",
            mcpTransport: transport,
        });
    expect(options("--only", "client,server,mcp", "--mcp-transport", transport)).toMatchObject({
        client: true,
        server: true,
        mcpTransport: transport,
    });
});

it("ignores HTTP TLS defaults for stdio-only runs", () => {
    vi.stubEnv("DOOC_TLS_CERT", "/missing/cert.pem");
    vi.stubEnv("DOOC_TLS_KEY", "/missing/key.pem");
    expect(options("--mcp-transport", "stdio")).not.toHaveProperty("tls");
});

it("includes the presence address in standalone editors", async () => {
    const url = "wss://presence.example/presence";
    expect(options("--collab-url", "https://presence.example").collabUrl).toBe(url);
    for (const flags of [[], ["--only", "client"]]) {
        const out = join(fixture(), "editor");
        await buildApplication(options("build", ...flags, "--out", out, "--collab-url", url));
        expect(vi.mocked(clientAssets).mock.lastCall?.[0]).toBeUndefined();
        expect(vi.mocked(clientAssets).mock.lastCall?.[1]).toMatchObject({ collabUrl: url });
        expect(readdirSync(out)).toEqual(["index.html"]);
    }
});

it.each([
    ["--only", ""],
    ["--only", "client,unknown"],
    ["--only", "server,"],
    ["--only", "mcp", "--only", "other"],
    ["--out", "output"],
    ["run", "--split"],
    ["one", "two"],
    ["build", "folder"],
    ["--only", "server", "--collab-url", "https://presence.example"],
    ["--collab-url", "ws://presence.example"],
    ["--collab-url", "https://secret@presence.example"],
    ["--collab-url", "https://presence.example/?token=test"],
    ["--only", "mcp", "--relay-url", "https://relay.example"],
    ["--only", "client", "--relay-url", "https://relay.example"],
    ["build", "--relay-url", "http://relay.example"],
    ["build", "--relay-url", "https://relay.example/mcp"],
    ["build", "--relay-url", "https://secret@relay.example"],
    ["--only", "client", "--client-origin", "https://workspace.example"],
    ["build", "--only", "server", "--workspace-url", "ws://localhost:3001"],
    ["--only", "mcp", "--workspace-url", "ws://localhost:3001"],
    ["--viewer-plugins", "./plugins.mjs"],
    ["--mcp-transport", "invalid"],
    ["--mcp-port", "3000"],
    ["--mcp-port", "65536"],
    ["--only", "mcp", "--mcp-port", "4100"],
    ["--mcp-port", "4100", "--mcp-transport", "stdio"],
    ["build", "--mcp-port", "4100"],
    ["--workspace-url", "https://workspace.example", "--mcp-transport", "stdio"],
    ["--only", "client,server", "--mcp-transport", "http"],
    ["--only", "client", "--reader-plugins", "./plugins.mjs"],
    ["--mcp-transport", "stdio", "--port", "4000"],
    ["--mcp-transport", "stdio", "--client-origin", "http://localhost:3000"],
    ["--mcp-transport", "stdio", "--tls-cert", "cert.pem", "--tls-key", "key.pem"],
    ["build", "--port", "4000"],
    ["build", "--repo", "https://example.com/docs.git"],
    ["build", "--tls-cert", "cert.pem", "--tls-key", "key.pem"],
    ["--only", "server", "--tls-cert", "cert.pem"],
    ["--only", "server", "--tls-key", "key.pem"],
    ["--only", "client", "--shared", "main"],
    ["--only", "server", "--shared", ""],
    ["--only", "server,mcp", "--shared", "main"],
    ["build", "--shared", "main"],
    ...["0", "65536", "1.5", "abc", "-1"].map((port) => ["--port", port]),
])("rejects an invalid command before starting work: %j", (...args) => {
    expect(() => options(...args)).toThrow();
    expect(clientAssets).not.toHaveBeenCalled();
});

it("opens the reader and its workspace at the root without serving native MCP", async () => {
    const project = fixture();
    vi.mocked(clientAssets).mockResolvedValueOnce(
        new Map([["index.html", Buffer.from("Static client")]]),
    );
    const parsed = parseApplicationOptions("reader", [project]);
    if (!parsed) throw new Error("Expected reader options");
    parsed.port = 0;
    const running = await runApplication(parsed);
    const address = running.server.address();
    if (!address || typeof address === "string") throw new Error("Missing address");
    const origin = `http://127.0.0.1:${address.port}`;
    const socket = new WebSocket(`${origin.replace("http:", "ws:")}/`, {
        origin: parsed.origin,
    });
    try {
        await new Promise<void>((resolve, reject) => {
            socket.once("open", resolve);
            socket.once("error", reject);
        });
        const workspace = createWorkspaceClient({
            send: (message) => socket.send(JSON.stringify(message)),
            receive: (handler) =>
                socket.on("message", (data) => handler(JSON.parse(data.toString()))),
            closed: (handler) => socket.on("close", handler),
        });
        expect(await workspace.request("hello")).toMatchObject({ readOnly: true });
        expectOperationWarnings("files operation failed");
        await expect(workspace.request("files", { action: "upload" })).rejects.toThrow("read-only");
        for (const name of ["guide", "client", "server", "mcp"])
            expect(await (await fetch(`${origin}/${name}`)).text()).toBe("Static client");
        const root = await fetch(origin, { redirect: "manual" });
        expect(root.status).toBe(200);
        expect(root.headers.get("location")).toBeNull();
        for (const path of ["/api/workspace", "/api/plugins", "/api/save"])
            expect((await fetch(`${origin}${path}`)).status).toBe(404);
        expect(
            (await fetch(`${origin}/api/plugins`, { method: "POST", body: '{"action":"act"}' }))
                .status,
        ).toBe(405);
        const ping = await fetch(`${origin}/mcp`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json, text/event-stream",
            },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        });
        expect(ping.status).toBe(405);
        expect(running.mcpUrl).toBeUndefined();
        expect(clientAssets).toHaveBeenCalledWith("ws://localhost:3000/", {
            versions: "latest",
            readOnly: true,
            client: true,
            worker: true,
        });
    } finally {
        await running.close();
        socket.terminate();
    }
    expect(running.server.listening).toBe(false);
});

it.each([
    "editor",
    "reader",
] as const)("runs development %s with matching client and MCP permissions", async (product) => {
    const project = fixture();
    writeFileSync(join(project, "dooc.yaml"), "document:\n  title: Guide\n  url: guide.md\n");
    writeFileSync(join(project, "guide.md"), "Committed document.\n");
    await git(project, ["init", "-b", "main"]);
    await git(project, ["add", "."]);
    await git(project, ["config", "user.name", "Test"]);
    await git(project, ["config", "user.email", "test@example.com"]);
    await git(project, ["config", "commit.gpgsign", "false"]);
    await git(project, ["commit", "-m", "Initial document"]);
    writeFileSync(join(project, "guide.md"), "Latest committed document.\n");
    await git(project, ["commit", "-am", "Second document version"]);
    writeFileSync(join(project, "guide.md"), "Uncommitted development content.\n");
    vi.mocked(clientAssets).mockResolvedValueOnce(
        new Map([["index.html", Buffer.from("Development client")]]),
    );
    const ready = vi.spyOn(terminal, "ready");
    const parsed = parseApplicationOptions(product, [
        project,
        "--only",
        "client,server,mcp,web-mcp",
    ]);
    if (!parsed) throw new Error("Missing options");
    parsed.port = 0;
    const running = await runApplication(parsed, true);
    const readOnly = product === "reader";
    let socket: WebSocket | undefined;
    try {
        const address = running.server.address();
        if (!address || typeof address === "string") throw new Error("Missing address");
        const origin = `http://127.0.0.1:${address.port}`;
        for (const path of ["/", "/guide.pdf", "/client", "/server", "/mcp"])
            expect(
                await (
                    await fetch(`${origin}${path}`, { headers: { Accept: "text/html" } })
                ).text(),
            ).toBe("Development client");
        expect((await fetch(origin, { redirect: "manual" })).status).toBe(200);
        for (const path of ["/assets/missing.js", "/api/save"])
            expect((await fetch(`${origin}${path}`)).status).toBe(404);
        const connection = new WebSocket(`${origin.replace("http:", "ws:")}/`, {
            origin: parsed.origin,
        });
        socket = connection;
        await new Promise<void>((resolve, reject) => {
            connection.once("open", resolve);
            connection.once("error", reject);
        });
        const client = createWorkspaceClient({
            send: (message) => connection.send(JSON.stringify(message)),
            receive: (handler) =>
                connection.on("message", (data) => handler(JSON.parse(data.toString()))),
            closed: (handler) => connection.on("close", handler),
        });
        expect(await client.request("hello")).toMatchObject({
            readOnly,
            ops: expect.arrayContaining(["mcp"]),
        });
        const readGuide = { name: "read_file", args: { file: "guide.md" } };
        expect(await client.request("mcp", readGuide)).toMatchObject({
            content: "Uncommitted development content.\n",
        });
        const writeInTab = {
            name: "write_file",
            args: { file: "in-tab.txt", content: "From WebMCP", base: null },
        };
        if (readOnly) {
            await expect(client.request("mcp", writeInTab)).rejects.toThrow("read-only");
            expect(existsSync(join(project, "in-tab.txt"))).toBe(false);
        } else {
            await expect(client.request("mcp", { name: "build" })).rejects.toThrow("Unknown tool");
            await client.request("mcp", writeInTab);
            expect(readFileSync(join(project, "in-tab.txt"), "utf8")).toBe("From WebMCP");
            const historical = await client.request<{ id: string }>("versions", {
                action: "open",
                version: "0.0.0",
            });
            expect(
                await client.request("mcp", { ...readGuide, workspace: historical.id }),
            ).toMatchObject({
                content: "Committed document.\n",
            });
            await expect(
                client.request("mcp", { ...writeInTab, workspace: historical.id }),
            ).rejects.toThrow("read-only");
        }
        const request = { method: "GET", url: "/", headers: {}, body: "" };
        const response = await client.request<{ body: string }>("http", request);
        expect(response.body.includes('src="/assets/edit.js"')).toBe(!readOnly);
        expect(response.body.includes('src="/assets/download.js"')).toBe(!readOnly);
        expect(response.body).toContain("Uncommitted development content.");
        if (readOnly) {
            expectOperationWarnings(
                "POST /api/save failed",
                "files operation failed",
                "git operation failed",
                "history operation failed",
                "workspaces operation failed",
            );
            for (const [op, args] of [
                ["http", { method: "POST", url: "/api/save", body: "{}", headers: {} }],
                ["files", { action: "upload", name: "test.txt", data: "eA==" }],
                ["git", { action: "commit", message: "Change" }],
                ["history", { action: "restore" }],
                ["workspaces", { action: "branch", branch: "new", create: true }],
                ["extensions", { action: "install", file: "plugin.zip", data: "", base: null }],
                ["plugins", { action: "act", plugin: "sample" }],
            ] as const)
                await expect(client.request(op, { ...args, readOnly: false })).rejects.toThrow(
                    "read-only",
                );
        } else {
            const uploaded = await client.request<{ file: string }>("files", {
                action: "upload",
                name: "test.txt",
                data: "eA==",
            });
            expect(readFileSync(join(project, uploaded.file), "utf8")).toBe("x");
        }
        const changed = new Promise<void>((resolve) => {
            const stop = client.on("change", () => {
                stop();
                resolve();
            });
        });
        writeFileSync(join(project, "guide.md"), "Updated development content.\n");
        await changed;
        expect((await client.request<{ body: string }>("http", request)).body).toContain(
            "Updated development content.",
        );
        const { mcpUrl } = running;
        if (!mcpUrl) throw new Error("Missing native MCP URL");
        expect(new URL(mcpUrl).port).not.toBe(String(address.port));
        expect((await fetch(`${origin}/mcp`, { method: "POST" })).status).toBe(405);
        const rpc = async (method: string, params: Record<string, unknown> = {}) => {
            const response = await fetch(mcpUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json, text/event-stream",
                },
                body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            });
            expect(response.status).toBe(200);
            return response.json();
        };
        const names = (await rpc("tools/list")).result.tools.map(
            (tool: { name: string }) => tool.name,
        );
        expect(names).toContain("read_file");
        const read = await rpc("tools/call", {
            name: "read_file",
            arguments: { file: "guide.md" },
        });
        expect(JSON.parse(read.result.content[0].text)).toMatchObject({
            content: "Updated development content.\n",
        });
        const write = {
            name: "write_file",
            arguments: { file: "mcp-note.txt", content: "Written through editor MCP", base: null },
        };
        if (readOnly) {
            for (const name of [
                "write_file",
                "write_doc",
                "add_doc",
                "delete_doc",
                "git",
                "build",
                "history",
            ]) {
                expect(names).not.toContain(name);
                expect(await rpc("tools/call", { ...write, name })).toMatchObject({
                    error: { code: -32602 },
                });
            }
            expect(existsSync(join(project, "mcp-note.txt"))).toBe(false);
        } else {
            expect(names).toContain("write_file");
            expect((await rpc("tools/call", write)).result.isError).toBe(false);
            expect(readFileSync(join(project, "mcp-note.txt"), "utf8")).toBe(
                "Written through editor MCP",
            );
        }
        expect(clientAssets).toHaveBeenCalledWith(
            "ws://localhost:3000/",
            expect.objectContaining({ readOnly, worker: true, mcp: true }),
        );
        expect(ready).toHaveBeenCalledWith(
            {
                [product === "editor" ? "Editor" : "Reader"]: `http://localhost:${address.port}/`,
                MCP: mcpUrl,
            },
            true,
        );
    } finally {
        await running.close();
        socket?.terminate();
        ready.mockRestore();
    }
    expect(running.server.listening).toBe(false);
}, 20_000);

it("releases its workspace service when the application port is occupied", async () => {
    const project = fixture();
    const occupied = createServer();
    await new Promise<void>((resolve, reject) => {
        occupied.once("error", reject);
        occupied.listen(0, "127.0.0.1", resolve);
    });
    const address = occupied.address();
    if (!address || typeof address === "string") throw new Error("Missing address");
    try {
        await expect(
            runApplication(
                options("--only", "server,mcp", "--port", String(address.port), project),
            ),
        ).rejects.toThrow("EADDRINUSE");
        expect(occupied.listening).toBe(true);
    } finally {
        await new Promise<void>((resolve) => occupied.close(() => resolve()));
    }
});

it("releases the UI port when MCP cannot bind, then retries both fixed ports", async () => {
    const project = fixture();
    const occupied = createServer();
    await new Promise<void>((resolve, reject) =>
        occupied.once("error", reject).listen(0, "127.0.0.1", resolve),
    );
    const address = occupied.address();
    if (!address || typeof address === "string") throw new Error("Missing MCP port");
    const ui = await runApplication({ ...options(project), port: 0 });
    const uiPort = ui.server.address();
    await ui.close();
    if (!uiPort || typeof uiPort === "string") throw new Error("Missing UI port");
    const parsed = options(
        project,
        "--port",
        String(uiPort.port),
        "--mcp-port",
        String(address.port),
    );
    try {
        await expect(runApplication(parsed)).rejects.toThrow("EADDRINUSE");
    } finally {
        await new Promise<void>((resolve) => occupied.close(() => resolve()));
    }
    const running = await runApplication(parsed);
    try {
        expect(running.mcpUrl).toBe(`http://localhost:${address.port}/mcp`);
        expect(running.server.address()).toMatchObject({ port: uiPort.port });
    } finally {
        await running.close();
    }
    await expect(fetch(`http://localhost:${address.port}/mcp`)).rejects.toThrow();
});

it("serves the client and its Worker without a local project", async () => {
    const parsed = options("--only", "client");
    parsed.port = 0;
    const running = await runApplication(parsed);
    try {
        expect(clientAssets).toHaveBeenCalledWith(undefined, {
            readOnly: false,
            client: true,
            worker: true,
        });
    } finally {
        await running.close();
    }
});

it.each([false, true])("closes stdio and selected HTTP components (server=%s)", async (server) => {
    const project = fixture();
    const stopped = vi.fn();
    const start = vi.spyOn(mcp, "startMcp").mockImplementation(
        (_root, _options, signal) =>
            new Promise<void>((resolve) => {
                signal?.addEventListener(
                    "abort",
                    () => {
                        stopped();
                        resolve();
                    },
                    { once: true },
                );
            }),
    );
    const parsed = options("--mcp-transport", "stdio", project);
    parsed.server = server;
    parsed.port = 0;
    const running = await runApplication(parsed);
    try {
        expect(start).toHaveBeenCalledWith(
            project,
            expect.objectContaining({ readOnly: false }),
            expect.any(AbortSignal),
        );
        expect(running.done).toBeInstanceOf(Promise);
        expect(running.server.listening).toBe(server);
        const address = running.server.address();
        if (server && address && typeof address === "object")
            expect((await fetch(`http://127.0.0.1:${address.port}/mcp`)).status).toBe(404);
        else expect(address).toBeNull();
    } finally {
        await Promise.all([running.close(), running.close()]);
        start.mockRestore();
    }
    await running.done;
    expect(stopped).toHaveBeenCalledOnce();
    expect(running.server.listening).toBe(false);
});

it.each([
    "editor",
    "reader",
] as const)("writes a standalone %s without a project or sidecars", async (product) => {
    const parsed = parseApplicationOptions(product, ["build"]);
    if (!parsed) throw new Error("Expected build options");
    expect(parsed.out).toBe(join(process.cwd(), `dooc-${product}.html`));
    expect(parsed.project).toBeUndefined();
    const root = fixture();
    const out = join(root, "application.html");
    await buildApplication({ ...parsed, out });
    expect(clientAssets).toHaveBeenLastCalledWith(
        undefined,
        expect.objectContaining({
            readOnly: product === "reader",
            worker: true,
        }),
    );
    expect(readdirSync(root).sort()).toEqual(["application.html", "dooc.yaml"]);
    expect(readFileSync(out, "utf8")).toContain('id="dooc-application"');
    writeFileSync(out, "Existing file");
    await expect(buildApplication({ ...parsed, out })).rejects.toThrow("already exists");
    expect(readFileSync(out, "utf8")).toBe("Existing file");
});

it("rejects native services and project inputs in HTML builds", () => {
    const out = join(fixture(), "site");
    for (const flags of [
        ["dooc.yaml"],
        ["--only", "server"],
        ["--only", "mcp"],
        ["--only", "web-mcp,server"],
        ["--mcp-transport", "stdio"],
        ["--reader-plugins", "./plugins.mjs"],
    ])
        expect(() => options("build", ...flags, "--out", out)).toThrow();
    expect(existsSync(out)).toBe(false);
});

it.each([
    "editor",
    "reader",
] as const)("writes a split %s with cacheable assets and preserves existing files", async (product) => {
    const root = fixture();
    const directory = join(root, "public", product);
    const parse = (...flags: string[]) =>
        parseApplicationOptions(product, ["build", "--split", ...flags]);
    expect(parse()?.out).toBe(join(process.cwd(), `dooc-${product}`, "index.html"));
    expect(() => parse("--out", join(root, "app.html"))).toThrow("--out <directory>");
    expect(() => parse("--out", join(root, "dooc.yaml"))).toThrow("--out <directory>");
    if (product === "editor") {
        mkdirSync(directory, { recursive: true });
        writeFileSync(join(directory, "keep.txt"), "Existing site file");
    }
    const options = parse("--out", directory);
    if (!options) throw new Error("Expected split build options");
    await buildApplication(options);
    const shell = readFileSync(join(directory, "index.html"), "utf8");
    const [release] = readdirSync(join(directory, "dooc-assets"));
    expect(release).toMatch(/^[a-f0-9]{64}$/);
    const assets = `dooc-assets/${release}/assets`;
    expect(shell).toContain(`src="./${assets}/client.js"`);
    expect(shell).not.toContain('id="dooc-application"');
    expect(readFileSync(join(directory, assets, "client.js"), "utf8")).toBe("Client");
    expect(readFileSync(join(directory, assets, "workspace-worker.js"), "utf8")).toBe("Worker");
    await expect(buildApplication(options)).rejects.toThrow("already exists");
    if (product === "editor")
        expect(readFileSync(join(directory, "keep.txt"), "utf8")).toBe("Existing site file");
    expect(readdirSync(root).sort()).toEqual(["dooc.yaml", "public"]);
});

it("gives identical application assets stable CDN URLs and changes them with the content", async () => {
    const files = await clientAssets();
    const first = splitApplication(files, "reader");
    const reordered = splitApplication(new Map([...files].reverse()), "reader");
    expect(reordered.data).toBe(first.data);
    expect(reordered.files).toEqual(first.files);
    files.set("assets/workspace-worker.js", Buffer.from("Updated worker"));
    const updated = splitApplication(files, "reader");
    expect(updated.data).not.toBe(first.data);
    for (const name of first.files.keys()) expect(updated.files.has(name)).toBe(false);
});

it("builds a static client pointing to an explicit workspace", async () => {
    const out = join(fixture(), "site");
    await buildApplication(
        options("build", "--workspace-url", "https://workspace.example", "--out", out),
    );
    expect(clientAssets).toHaveBeenLastCalledWith(
        "wss://workspace.example/",
        expect.objectContaining({
            worker: true,
            client: true,
        }),
    );
    expect(existsSync(join(out, "start.mjs"))).toBe(false);
});
it("embeds browser MCP with an optional relay", async () => {
    for (const flags of [[], ["--only", "web-mcp"]]) {
        const out = join(fixture(), "editor");
        const parsed = options(
            "build",
            ...flags,
            "--relay-url",
            "https://relay.example/",
            "--out",
            out,
        );
        await buildApplication(parsed);
        expect(clientAssets).toHaveBeenLastCalledWith(
            undefined,
            expect.objectContaining({
                client: true,
                worker: true,
                relayUrl: "https://relay.example",
                mcp: true,
            }),
        );
        expect(readdirSync(out)).toEqual(["index.html"]);
    }
});

it.each(["run", "build"])("selects browser and native MCP independently during %s", (action) => {
    const args = [action];
    expect(options(...args).browserMcp).toBe(true);
    expect(parseApplicationOptions("reader", args)?.browserMcp).toBe(false);
    for (const product of ["reader", "editor"] as const) {
        for (const selection of action === "run" ? ["client", "client,server"] : ["client"])
            expect(
                parseApplicationOptions(product, [...args, "--only", selection])?.browserMcp,
            ).toBe(false);
        expect(parseApplicationOptions(product, [...args, "--only", "web-mcp"])).toMatchObject({
            client: true,
            server: false,
            mcp: false,
            browserMcp: true,
        });
        expect(
            parseApplicationOptions(product, [...args, "--relay-url", "https://relay.example"])
                ?.browserMcp,
        ).toBe(true);
        if (action === "run")
            expect(
                parseApplicationOptions(product, [...args, "--mcp-transport", "stdio"]),
            ).toMatchObject({ client: false, server: false, mcp: true, browserMcp: false });
    }
});

it("preserves explicit TLS and plugin settings over their environment defaults", () => {
    vi.stubEnv("DOOC_TLS_CERT", "/default/cert.pem");
    vi.stubEnv("DOOC_TLS_KEY", "/default/key.pem");
    vi.stubEnv("DOOC_READER_PLUGINS", "./default.mjs");
    expect(options(".")).toMatchObject({
        tls: { cert: "/default/cert.pem", key: "/default/key.pem" },
        origin: "https://localhost:3000",
        pluginModule: "./default.mjs",
    });
    expect(options("run").pluginModule).toBeUndefined();
    expect(
        options(
            "--only",
            "server",
            "--tls-cert",
            "/chosen/cert.pem",
            "--tls-key",
            "/chosen/key.pem",
            "--reader-plugins",
            "./chosen.mjs",
            "--shared",
            "main",
        ),
    ).toMatchObject({
        tls: { cert: "/chosen/cert.pem", key: "/chosen/key.pem" },
        pluginModule: "./chosen.mjs",
        shared: "main",
    });
    expect(options("build")).not.toHaveProperty("tls");
    expect(() => parseApplicationOptions("reader", ["--shared", "main"])).toThrow("Unknown option");
});

it.each(["folder", "manifest", "file URL"])("opens a local %s without cloning", async (kind) => {
    const root = fixture();
    const manifest = join(root, "team.dooc.yaml");
    writeFileSync(manifest, "docs: []\n");
    const source =
        kind === "folder" ? root : kind === "manifest" ? manifest : pathToFileURL(manifest).href;
    const parsed = options("--only", "server", source);
    parsed.port = 0;
    const running = await runApplication(parsed);
    try {
        expect(prepareGitWorkspace).not.toHaveBeenCalled();
        expect(running.server.listening).toBe(true);
    } finally {
        await running.close();
    }
});

it.each([
    "editor",
    "reader",
] as const)("opens a protected Git workspace for %s and disposes it on shutdown", async (product) => {
    const root = fixture();
    const dispose = vi.fn();
    vi.mocked(prepareGitWorkspace).mockResolvedValueOnce({
        root,
        manifest: join(root, "dooc.yaml"),
        dispose,
        reused: false,
    });
    vi.stubEnv("GIT_DIR", "/caller/.git");
    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("GIT_CONFIG_KEY_0", "core.worktree");
    vi.stubEnv("GIT_CONFIG_VALUE_0", "/caller");
    vi.stubEnv("DOOC_REMOTE_WORKSPACE", "0");
    const parsed = options(
        "--only",
        "server",
        "docs",
        "--repo",
        "https://example.com/repository.git",
    );
    parsed.product = product;
    parsed.port = 0;
    const running = await runApplication(parsed);
    try {
        expect(prepareGitWorkspace).toHaveBeenCalledWith(
            "https://example.com/repository.git",
            product === "editor" ? "edit" : "view",
            { path: "docs" },
        );
        for (const key of ["GIT_DIR", "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"])
            expect(process.env[key]).toBeUndefined();
        expect(process.env.DOOC_REMOTE_WORKSPACE).toBe("1");
        expect(dispose).not.toHaveBeenCalled();
    } finally {
        await running.close();
    }
    expect(dispose).toHaveBeenCalledOnce();
});

it("rejects invalid local projects and failed clones before listening", async () => {
    for (const project of [
        "/missing/dooc.yaml",
        "https://example.com/repo.git",
        "file:///tmp/docs?query=1",
    ]) {
        const parsed = options("--only", "server", project);
        parsed.port = 0;
        await expect(runApplication(parsed)).rejects.toThrow();
    }
    vi.mocked(prepareGitWorkspace).mockRejectedValueOnce(new Error("Git unavailable"));
    const parsed = options("--only", "server", "--repo", "https://example.com/repo.git");
    parsed.port = 0;
    await expect(runApplication(parsed)).rejects.toThrow("Git unavailable");
});

it("parses the options shared by the editor and reader", () => {
    const root = fixture();
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    try {
        const sources = (...args: string[]) =>
            parseBothApplicationOptions(args)?.map(({ product, port, project, server }) => ({
                product,
                port,
                project,
                server,
            }));
        expect(sources()).toEqual([
            { product: "editor", port: 3000, project: ".", server: true },
            { product: "reader", port: 3001, project: ".", server: true },
        ]);
        expect(sources("./other", "--port", "4100")).toEqual([
            { product: "editor", port: 4100, project: "./other", server: true },
            { product: "reader", port: 4101, project: "./other", server: true },
        ]);
        expect(
            parseBothApplicationOptions([
                "--workspace-url",
                "wss://workspace.example/",
                "--viewers",
                "minimum",
            ]),
        ).toMatchObject([
            { workspaceUrl: "wss://workspace.example/", viewers: "minimum", server: false },
            { workspaceUrl: "wss://workspace.example/", viewers: "minimum", server: false },
        ]);
        expect(parseBothApplicationOptions(["--help"])).toBeUndefined();
        for (const option of ["--shared", "--versions", "--collab-url", "--only", "--mcp-port"])
            expect(() => parseBothApplicationOptions([option, "4000"])).toThrow(option);
        expect(() => parseBothApplicationOptions(["--port", "65535"])).toThrow("below 65535");
    } finally {
        cwd.mockRestore();
    }
});

it("starts the editor and reader together and releases both when a port is taken", async () => {
    const root = fixture();
    const blocker = createServer((_req, res) => res.writeHead(404).end());
    // Find two free neighboring ports, then occupy the reader's.
    let port = 0;
    for (let attempt = 0; attempt < 20 && !port; attempt++) {
        const probe = createServer();
        await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
        const address = probe.address();
        if (!address || typeof address === "string") throw new Error("Expected a port");
        port = await new Promise<number>((resolve) => {
            blocker.once("error", () => resolve(0));
            blocker.listen(address.port + 1, "127.0.0.1", () => resolve(address.port));
        });
        await new Promise((resolve) => probe.close(resolve));
    }
    const ready = vi.spyOn(terminal, "ready").mockImplementation(() => {});
    const once = vi.spyOn(process, "once");
    await expect(bothApplicationsCommand([root, "--port", String(port)])).rejects.toThrow(
        `Port ${port + 1} is already in use`,
    );
    expect(ready).not.toHaveBeenCalled();
    await expect(fetch(`http://localhost:${port}/`)).rejects.toThrow();
    await new Promise((resolve) => blocker.close(resolve));

    await bothApplicationsCommand([root, "--port", String(port)]);
    try {
        expect(ready).toHaveBeenCalledExactlyOnceWith(
            {
                Editor: `http://localhost:${port}/`,
                Reader: `http://localhost:${port + 1}/`,
            },
            false,
            {},
        );
        for (const each of [port, port + 1])
            expect((await fetch(`http://localhost:${each}/`)).status).toBe(200);
        await bothApplicationsCommand([join(root, "dooc.yaml"), "--port", String(port)]);
        expect(ready).toHaveBeenCalledTimes(2);
        expect(ready).toHaveBeenLastCalledWith(
            {
                Editor: `http://localhost:${port}/`,
                Reader: `http://localhost:${port + 1}/`,
            },
            false,
            { Editor: { text: "already running" }, Reader: { text: "already running" } },
        );
        // Other workspaces and options never pass for this launch.
        for (const args of [[fixture()], [root, "--viewers", "minimum"]])
            await expect(
                bothApplicationsCommand([...args, "--port", String(port)]),
            ).rejects.toThrow(`Port ${port} is already in use`);
    } finally {
        for (const signal of ["SIGINT", "SIGTERM"]) {
            const stop = once.mock.calls.findLast(([event]) => event === signal)?.[1];
            expect(stop).toBeDefined();
            stop?.();
            if (stop) process.removeListener(signal, stop);
        }
        ready.mockRestore();
        once.mockRestore();
    }
    await vi.waitFor(async () => {
        for (const each of [port, port + 1])
            await expect(fetch(`http://localhost:${each}/`)).rejects.toThrow();
    });
}, 20_000); // Launches both applications several times.

it("creates a missing manifest once and leaves everything else alone", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-application-init-"));
    roots.push(root);
    const blocker = createServer((_req, res) => res.writeHead(404).end());
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const address = blocker.address();
    if (!address || typeof address === "string") throw new Error("Expected a port");
    const manifest = vi.spyOn(terminal, "manifest").mockImplementation(() => {});
    const failed = vi.spyOn(terminal, "failed").mockImplementation(() => {});
    // An occupied port stops each run after it prepares the workspace.
    const run = (source: string) =>
        bothApplicationsCommand([source, "--port", String(address.port)]);
    try {
        const file = join(root, "dooc.yaml");
        await expect(run(root)).rejects.toThrow("already in use");
        expect(manifest).toHaveBeenLastCalledWith(file, true);
        expect(failed).toHaveBeenCalledWith("Editor");
        writeFileSync(file, "document:\n  title: Mine\n");
        await expect(run(root)).rejects.toThrow("already in use");
        expect(readFileSync(file, "utf8")).toBe("document:\n  title: Mine\n");
        expect(manifest).toHaveBeenLastCalledWith(file, false);

        await expect(run(join(root, "missing"))).rejects.toThrow("Specify an existing");
        expect(existsSync(join(root, "missing"))).toBe(false);
        const named = join(root, "named");
        mkdirSync(named);
        writeFileSync(join(named, "team.dooc.yaml"), "document: {}\n");
        await expect(run(named)).rejects.toThrow("Specify an existing");
        expect(readdirSync(named)).toEqual(["team.dooc.yaml"]);
    } finally {
        manifest.mockRestore();
        failed.mockRestore();
        await new Promise((resolve) => blocker.close(resolve));
    }
});
