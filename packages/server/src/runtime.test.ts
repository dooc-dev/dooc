import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
    createServer,
    type IncomingMessage,
    type RequestListener,
    type Server,
    type ServerResponse,
} from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { expectOperationWarnings } from "../../../scripts/test/operation-warnings.js";
import { fetchPublicFile } from "../../engine/src/compiler/public-file.js";
import { createWorkspaceClient } from "../../workspace/src/client.js";
import { portPair } from "../../workspace/src/protocol.js";
import { createWorkspaceServer } from "../../workspace/src/server.js";

vi.mock("node:http", async (original) => ({
    ...(await original<typeof import("node:http")>()),
    createServer: vi.fn(),
}));
vi.mock("node:child_process", async (original) => ({
    ...(await original<typeof import("node:child_process")>()),
    execFileSync: vi.fn(),
}));
vi.mock("../../engine/src/compiler/public-file.js", () => ({ fetchPublicFile: vi.fn() }));
vi.mock("../../workspace/src/server.js", async (original) => {
    const real = await original<typeof import("../../workspace/src/server.js")>();
    return { ...real, createWorkspaceServer: vi.fn(real.createWorkspaceServer) };
});

let root: string;
afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    if (root) rmSync(root, { recursive: true, force: true });
});

it("injects and replaces network policy at runtime without editor controls or persistent settings", async () => {
    root = mkdtempSync(join(tmpdir(), "dooc-reader-runtime-"));
    mkdirSync(join(root, "content"));
    writeFileSync(join(root, "dooc.yaml"), "docs: [guide]\n");
    const file = "https://example.com/runtime-policy.txt";
    writeFileSync(join(root, "content/guide.md"), "Runtime policy fixture.\n");
    const oldSettings = join(root, "allowed-domains.json");
    writeFileSync(oldSettings, JSON.stringify({ domains: ["old.example.com"] }));
    const module = join(root, "reader.mjs");
    writeFileSync(
        module,
        `export default {
        plugins: [], allowedDomains: ["initial.example.com"],
        setup(reader) { reader.setAllowedDomains(["setup.example.com"]); },
    };`,
    );
    vi.stubEnv("DOCS_ROOT", root);
    vi.stubEnv("DOCS_HMR", "0");
    vi.stubEnv("DOOC_ALLOWED_DOMAINS_FILE", oldSettings);
    vi.mocked(execFileSync).mockReturnValue(Buffer.from("Runtime sample content"));
    vi.mocked(fetchPublicFile).mockResolvedValue(Buffer.from("Runtime sample content"));
    let listener: RequestListener;
    const server = Object.assign(new EventEmitter(), { listen: vi.fn() });
    vi.mocked(createServer).mockImplementation((...args) => {
        listener = args.at(-1) as RequestListener;
        return server as unknown as Server;
    });
    const { startServer } = await import("./serve.js");
    const reader = await startServer("edit", 5179, module);
    const call = (
        path: string,
        input?: unknown,
        origin = "http://localhost:5179",
    ): Promise<{ status: number; body: string }> =>
        new Promise((resolve) => {
            const request = Object.assign(new PassThrough(), {
                url: path,
                method: input === undefined ? "GET" : "POST",
                headers: {
                    host: "localhost:5179",
                    origin,
                    "content-type": "application/json",
                },
                socket: { localPort: 5179 },
            });
            let status = 0;
            const response = {
                setHeader() {},
                writeHead(code: number) {
                    status = code;
                },
                end(body = "") {
                    resolve({ status, body });
                },
            };
            listener(request as unknown as IncomingMessage, response as unknown as ServerResponse);
            request.end(JSON.stringify(input ?? {}));
        });
    const page = async () => JSON.parse((await call("/api/page?route=/guide")).body);
    // File and Git control are workspace operations; `local` is false on a forwarded port.
    const connect = (local: boolean) => {
        const [near, far] = portPair();
        vi.mocked(createWorkspaceServer).mock.results[0]?.value.connect(far, { local });
        return createWorkspaceClient(near);
    };
    const workspace = connect(true);
    const changed = vi.fn();
    workspace.on("change", changed);
    expect(await workspace.request("files", { action: "complete", prefix: "content/" })).toEqual([
        "content/guide.md",
    ]);
    await expect(
        workspace.request("files", { action: "complete", prefix: "../" }),
    ).rejects.toThrow();
    // A page from another site cannot open the socket, and so cannot reach any operation.
    const socket = { destroy: vi.fn() };
    server.emit(
        "upgrade",
        {
            url: "/api/workspace",
            headers: { host: "localhost:5179", origin: "https://outside.example" },
            socket: { localPort: 5179 },
        },
        socket,
        Buffer.alloc(0),
    );
    expect(socket.destroy).toHaveBeenCalled();
    expect(
        (await call("/api/subformat", { file: "one.issue" }, "https://outside.example")).status,
    ).toBe(403);
    expect(
        (
            await call(
                "/api/site-title",
                { title: "Project", baseTitle: null },
                "https://outside.example",
            )
        ).status,
    ).toBe(403);
    expect(await call("/api/site-title", { title: "Project", baseTitle: null })).toMatchObject({
        status: 200,
    });
    expect(JSON.parse((await call("/api/nav")).body).siteTitle).toBe("Project");
    expect((await call("/api/site-title", { title: "Stale", baseTitle: null })).status).toBe(409);

    expectOperationWarnings("git operation failed");
    await expect(connect(false).request("git", { action: "push" })).rejects.toThrow(
        "same-origin local editor",
    );
    // Routes with no route-level check are covered by the shared write guard.
    for (const route of ["/api/save", "/api/delete", "/api/create", "/api/figure"])
        expect((await call(route, {}, "https://outside.example")).status).toBe(403);
    await expect(workspace.request("git", { action: "read" })).rejects.toThrow(
        "Git workspace is not available",
    );
    reader.setGitOrigin({ name: "External", capabilities: [], read: vi.fn(), execute: vi.fn() });
    expect(() => reader.setGitOrigin({} as never)).toThrow("Git origin");
    reader.setGitOrigin(undefined);
    const read = () => call("/api/textfile", { action: "read", file });
    expect((await page()).boot.previews.domains).toEqual(["setup.example.com"]);
    expect((await read()).status).toBe(400);
    expect(execFileSync).not.toHaveBeenCalled();
    expect(fetchPublicFile).not.toHaveBeenCalled();
    const html = await call("/guide");
    expect(html.status).toBe(200);
    expect(html.body).not.toContain("allowed-domains-open");
    expect(
        (
            await call("/api/allowed-domains", {
                action: "save",
                settings: { domains: ["example.com"] },
            })
        ).status,
    ).toBe(404);

    const domains = [" EXAMPLE.COM "];
    reader.setAllowedDomains(domains);
    domains.push("unvalidated.example.com");
    const allowed = await page();
    expect(allowed.boot.previews.domains).toEqual(["example.com"]);
    expect(allowed.errors).toEqual([]);
    const result = await read();
    expect(result.status).toBe(200);
    expect(JSON.parse(result.body).content).toBe("Runtime sample content");
    for (const invalid of [["*"], ["localhost"], ["example.com", "EXAMPLE.COM"], undefined]) {
        expect(() => reader.setAllowedDomains(invalid as string[])).toThrow();
    }
    expect((await page()).boot.previews.domains).toEqual(["example.com"]);
    expect(changed).toHaveBeenLastCalledWith({ kind: "content", files: [] });

    reader.setAllowedDomains([]);
    const revoked = await page();
    expect(revoked.boot.previews.domains).toEqual([]);
    const denied = await read();
    expect(denied.status).toBe(400);
    expect(denied.body).toContain("Domain is not allowed");
    expect(fetchPublicFile).toHaveBeenCalledTimes(1);
    reader.setWorkspace({
        protocol: "storage",
        folder: "host/documents",
        service: "Injected storage",
    });
    const storage = await call("/_files");
    expect(storage.body).toContain("host/documents");
    expect(storage.body).toContain("Injected storage");
    expect(storage.body).toContain('id="nav-library"');
    const subformats = await call("/_subformats");
    expect(subformats.status).toBe(200);
    expect(subformats.body).toContain('id="nav-subformats"');
    expect(
        subformats.body.match(/class="nav-link cur" href="\/_subformats(?:\?|")/),
    ).not.toBeNull();
    expect(subformats.body).toContain("No subformats configured. Add subformats to dooc.yaml.");
    expect(() => reader.setWorkspace({ protocol: "storage" } as never)).toThrow("Workspace");
    reader.setWorkspace({ protocol: "git", repo: "Injected repository", branch: "host/topic" });
    expect((await call("/guide")).body).toContain("Injected repository");
    reader.setWorkspace(undefined);
    expect((await call("/guide")).body).not.toContain("Injected repository");

    mkdirSync(join(root, "figures"));
    const payload = "Large figure data".repeat(10_000);
    writeFileSync(
        join(root, "figures/large.svg"),
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><!--${payload}--><rect width="20" height="20"/></svg>`,
    );
    writeFileSync(join(root, "content/guide.md"), "# Guide\n\n![](figures/large.svg)\n");
    const deferred = await call("/guide");
    expect(deferred.body).toContain("data-figure-preview=");
    expect(deferred.body).not.toContain(payload);
    expect(deferred.body).toContain('data-src="/assets/code-grammars.json"');
    expect(JSON.parse((await call("/assets/code-grammars.json")).body)).toBeInstanceOf(Array);
    expect(
        JSON.parse((await call("/assets/code-grammars.json?language=js")).body).map(
            (grammar: { name: string }) => grammar.name,
        ),
    ).toEqual(["javascript"]);
    expect(
        JSON.parse((await call("/assets/code-grammars.json?language=termth")).body).map(
            (grammar: { name: string }) => grammar.name,
        ),
    ).toEqual(["termth", "yaml"]);
    expect(JSON.parse((await call("/assets/code-grammars.json?language=unknown")).body)).toEqual(
        [],
    );
    const preview = await call("/api/figure-preview?file=figures%2Flarge.svg");
    expect(preview.status).toBe(200);
    expect(preview.body).toContain('sandbox=""');
    expect(preview.body).toContain(payload);
    expect((await call("/api/figure-preview?file=../private.svg")).status).toBe(404);
    writeFileSync(join(root, ".gitignore"), "figures/large.svg\n");
    expect((await call("/api/figure-preview?file=figures%2Flarge.svg")).status).toBe(404);

    const png = Buffer.alloc(80_000);
    png.write("89504e470d0a1a0a0000000d494844520000032000000190", "hex");
    writeFileSync(join(root, "figures/screen.png"), png);
    writeFileSync(join(root, "content/guide.md"), "![Screen](figures/screen.png)\n");
    for (const route of ["/guide", "/_format/png"]) {
        const html = (await call(route)).body;
        expect(html).toContain(
            'data-figure-size="image" style="width:800px;aspect-ratio:800 / 400"',
        );
        expect(html).not.toContain(png.toString("base64"));
    }
    const image = await call("/api/figure-preview?file=figures%2Fscreen.png&label=Screen");
    expect(image.body).toContain('width="800" height="400"');
    expect(image.body).toContain('alt="Screen"');
    expect(image.body).toContain(png.toString("base64"));
});
