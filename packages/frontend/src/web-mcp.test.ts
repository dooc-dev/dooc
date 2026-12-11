import { afterEach, expect, it, vi } from "vitest";
import {
    registerWorkspace,
    selectWorkspace,
    type WorkspaceConnection,
} from "../../workspace/src/connection.js";
import { attachWebMcp } from "./web-mcp.js";

afterEach(() => vi.unstubAllGlobals());

type RegisteredTool = {
    name: string;
    execute(args: unknown, client?: { signal: AbortSignal }): Promise<unknown>;
};

it("binds each tool to the selected workspace and withdraws writes on read-only revisions", async () => {
    const window = new EventTarget();
    const tools = new Map<string, RegisteredTool>();
    const registerTool = (tool: RegisteredTool, { signal }: { signal: AbortSignal }) => {
        if (tools.has(tool.name)) throw new Error("Duplicate tool registration");
        tools.set(tool.name, tool);
        signal.addEventListener("abort", () => tools.delete(tool.name), { once: true });
    };
    vi.stubGlobal("window", window);
    vi.stubGlobal("dispatchEvent", window.dispatchEvent.bind(window));
    vi.stubGlobal("document", { modelContext: { registerTool } });
    vi.stubGlobal("__doocConnections", undefined);
    const lifetime = new AbortController();
    const request = vi.fn().mockResolvedValue({ ok: true });
    const workspace: WorkspaceConnection = {
        id: "opened",
        label: "Workspace",
        fetch: vi.fn(),
        webMcpLifetime: lifetime.signal,
        client: { request, on: vi.fn(), opened: vi.fn() },
    };
    registerWorkspace(workspace);
    registerWorkspace({ ...workspace, id: "history", readOnly: true });
    registerWorkspace({ ...workspace, id: "socket", webMcpLifetime: undefined });
    const serverRequest = vi.fn().mockResolvedValue({ ok: true });
    registerWorkspace({
        ...workspace,
        id: "tmp",
        client: { ...workspace.client, request: serverRequest },
        webMcpLifetime: undefined,
        serverWebMcp: true,
    });
    expect(attachWebMcp(false)).toBe(true);
    expect(tools.size).toBe(0);
    selectWorkspace("opened");
    const write = tools.get("write_doc");
    const args = { id: "note", content: "New" };
    expect(await write?.execute(args)).toEqual({ ok: true });
    expect(request).toHaveBeenCalledWith(
        "mcp",
        { name: "write_doc", args },
        expect.any(AbortSignal),
    );

    selectWorkspace("history");
    expect(tools.has("read_doc")).toBe(true);
    expect(tools.has("write_doc")).toBe(false);
    expect(await write?.execute(args)).toHaveProperty("error");
    expect(request).toHaveBeenCalledTimes(1);
    selectWorkspace("socket");
    expect(tools.size).toBe(0);
    selectWorkspace("tmp");
    expect(await tools.get("write_doc")?.execute(args)).toEqual({ ok: true });
    expect(serverRequest).toHaveBeenCalledWith(
        "mcp",
        { name: "write_doc", args },
        expect.any(AbortSignal),
    );
    expect(tools.has("git")).toBe(false);
    selectWorkspace("opened");
    const controller = new AbortController();
    controller.abort();
    expect(await tools.get("write_doc")?.execute(args, controller)).toHaveProperty("error");
    expect(request).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("pagehide"));
    expect(tools.size).toBe(0);
    window.dispatchEvent(new Event("pageshow"));
    expect(tools.has("write_doc")).toBe(true);
    attachWebMcp(true);
    expect(tools.has("write_doc")).toBe(false);
    lifetime.abort();
    expect(tools.size).toBe(0);
});
