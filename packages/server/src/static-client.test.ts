import { createServer } from "node:http";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { PREVIEWERS } from "../../engine/src/core/previewers.js";
import { clientAssets, staticClientHandler } from "./static-client.js";

vi.mock("./assets.js", () => ({
    prebuilt: true,
    readReaderAsset: (name: string) => {
        if (name === "viewers/catalog.json")
            return Buffer.from(
                JSON.stringify(
                    PREVIEWERS.map(({ id }) => ({
                        name: id,
                        version: "1.0.0",
                        url: `./${id}.zip`,
                        sha256: "0".repeat(64),
                    })),
                ),
            );
        return Buffer.from(
            name === "workspace-worker.global.js"
                ? "({ readOnly: DOOC_READ_ONLY, mcp: DOOC_MCP })"
                : name,
        );
    },
}));
vi.mock("./serve.js", async (original) => ({
    ...(await original<typeof import("./serve.js")>()),
    bundleClient: vi.fn(async (name: string) => name),
}));
vi.mock("./terminal.js", () => ({ terminal: { ready: vi.fn() } }));
afterEach(() => vi.clearAllMocks());

it("emits only selected assets and configures the shared Worker", async () => {
    expect([...(await clientAssets(undefined, { client: false, worker: false }))]).toEqual([]);
    const worker = await clientAssets(undefined, { client: false, worker: true, readOnly: true });
    expect([...worker.keys()]).toEqual(["assets/workspace-worker.js", "assets/scalar.js"]);
    expect(runInNewContext(worker.get("assets/workspace-worker.js")?.toString() ?? "")).toEqual({
        readOnly: true,
        mcp: false,
    });
    const reader = await clientAssets("ws://localhost:4001", {
        readOnly: true,
        worker: false,
    });
    expect(reader.has("assets/edit.js")).toBe(false);
    expect(reader.has("assets/manifest.js")).toBe(false);
    expect(reader.has("assets/workspace-worker.js")).toBe(false);
    expect(reader.has("assets/client.js")).toBe(true);
    expect(reader.has("assets/scalar.js")).toBe(true);
    expect(reader.has("assets/viewers/table.zip")).toBe(true);
    const minimum = await clientAssets(undefined, { viewers: "minimum", worker: false });
    expect(reader.get("assets/graph.js")?.toString()).toBe("workspace-graphs.ts");
    expect(minimum.get("assets/graph.js")?.toString()).toBe("schema-graph-global.tsx");
    expect([...minimum.keys()].filter((key) => key.startsWith("assets/viewers/")).sort()).toEqual([
        "assets/viewers/catalog.json",
        "assets/viewers/markdown.js",
        "assets/viewers/markdown.zip",
    ]);
    expect(JSON.parse(reader.get("dooc-client.json")?.toString() ?? "{}")).toEqual({
        server: "ws://localhost:4001/",
        readOnly: true,
        worker: false,
    });
    const editor = await clientAssets();
    expect(JSON.parse(editor.get("dooc-client.json")?.toString() ?? "{}").workspaceHost).toBe(1);
    expect(editor.has("assets/edit.js")).toBe(true);
    expect(editor.has("assets/manifest.js")).toBe(true);
    expect(runInNewContext(editor.get("assets/workspace-worker.js")?.toString() ?? "")).toEqual({
        readOnly: false,
        mcp: false,
    });
    expect(editor.has("assets/mcp.js")).toBe(false);
    const mcp = await clientAssets(undefined, {
        readOnly: true,
        relayUrl: "https://relay.example",
    });
    expect(runInNewContext(mcp.get("assets/workspace-worker.js")?.toString() ?? "")).toEqual({
        readOnly: true,
        mcp: true,
    });
    expect(mcp.has("assets/mcp.js")).toBe(true);
    expect(JSON.parse(mcp.get("dooc-client.json")?.toString() ?? "{}")).toMatchObject({
        relayUrl: "https://relay.example",
        readOnly: true,
    });
    expect(mcp.get("dooc-client.json")?.toString()).not.toMatch(/token|credential|secret/);
});

it.each([
    [{ mcp: true }, true],
    [{ relayUrl: "https://relay.example" }, true],
    [{ mcp: false }, false],
    [{ mcp: true, readOnly: true }, false],
] as const)("sets MCP visibility in the initial editor HTML for %j", async (options, visible) => {
    const files = await clientAssets("ws://localhost:4001", { ...options, worker: false });
    const html = files.get("index.html")?.toString() ?? "";
    expect(html).toContain("data-client-loading");
    expect(/<body\b[^>]* data-web-mcp\b/.test(html)).toBe(visible);
    if (visible) expect(html).toMatch(/<button id="open-mcp"[^>]* disabled>/);
});

it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
])("fixes Worker capabilities (reader=%s, MCP=%s)", async (readOnly, mcp) => {
    const files = await clientAssets(undefined, { client: false, readOnly, mcp });
    const script = files.get("assets/workspace-worker.js")?.toString() ?? "";
    expect(runInNewContext(script)).toEqual({ readOnly, mcp });
    for (const name of ["DOOC_READ_ONLY", "DOOC_MCP"])
        expect(() => runInNewContext(`${script};\n${name}=false;`)).toThrow(/constant/);
});

it("serves document URLs at the root without accepting workspace API requests", async () => {
    const server = createServer(
        staticClientHandler(await clientAssets(undefined, { readOnly: true })),
    );
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing address");
    const origin = `http://127.0.0.1:${address.port}`;
    try {
        for (const route of [
            "",
            "/",
            "?lang=jpn",
            "/guide",
            "/guide/start",
            "/mcp",
            "/server",
            "/client",
        ]) {
            const response = await fetch(`${origin}${route}`, { redirect: "manual" });
            expect(response.status).toBe(200);
            expect(response.headers.get("location")).toBeNull();
            const html = await response.text();
            expect(html).toContain('<div id="client-start" hidden>');
            expect(html).toContain('id="nav-groups"');
            expect(html).toContain('id="client-loading" role="status"');
            expect(html).toContain("<style>");
            expect(html).toContain(`url(/assets/fonts/udev-gothic-regular.woff2)`);
            expect(html).toContain(`src="/assets/client.js"`);
        }
        expect(
            (await fetch(`${origin}/assets/workspace-worker.js`)).headers.get("content-type"),
        ).toContain("javascript");
        for (const route of ["/api/save", "/assets/missing.js", "/dooc.yaml"])
            expect((await fetch(`${origin}${route}`)).status).toBe(404);
        expect(
            (await fetch(`${origin}/assets/viewers/table.zip`)).headers.get("content-type"),
        ).toBe("application/zip");
        for (const route of ["/guide.pdf", "/File%20previews/checklist.txt", "/v1.0/start"]) {
            const response = await fetch(`${origin}${route}`, {
                headers: { Accept: "text/html,application/xhtml+xml" },
            });
            expect(response.status).toBe(200);
            expect(response.headers.get("content-type")).toContain("text/html");
            expect(await response.text()).toContain('id="client-loading" role="status"');
        }
        for (const route of ["/api/save", "/assets/missing.js"])
            expect(
                (
                    await fetch(`${origin}${route}`, {
                        headers: { Accept: "text/html" },
                    })
                ).status,
            ).toBe(404);
        expect((await fetch(`${origin}/api/save`, { method: "POST", body: "{}" })).status).toBe(
            405,
        );
    } finally {
        await new Promise<void>((resolve) => {
            server.close(() => resolve());
            server.closeAllConnections();
        });
    }
});
