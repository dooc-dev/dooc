import { afterEach, expect, it, vi } from "vitest";
import { createWorkspaceClient, watchWorkspaceFile, webSocketPort } from "./client.js";
import { registerWorkspace } from "./connection.js";
import { portPair } from "./protocol.js";

afterEach(() => {
    globalThis.__doocConnections = undefined;
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it("watches only the matching workspace file and stops on abort", async () => {
    vi.useFakeTimers();
    const [client, server] = portPair();
    registerWorkspace({ id: "docs", label: "Docs", client: createWorkspaceClient(client), fetch });
    const changed = vi.fn();
    const controller = new AbortController();
    watchWorkspaceFile("docs", "assets/a.svg", changed, controller.signal);
    const send = (files: string[]) =>
        server.send({ event: "change", data: { kind: "content", files } });
    send(["other/a.svg"]);
    send(["assets/b.svg", "assets/a.svg"]);
    send([]);
    await Promise.resolve();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    controller.abort();
    send(["assets/a.svg"]);
    await Promise.resolve();
    expect(changed).toHaveBeenCalledTimes(2);
});

it("detects external folder edits once even when the Worker reports the same change", async () => {
    vi.useFakeTimers();
    const [client, server] = portPair();
    const fileStamp = vi.fn().mockResolvedValue("1:20");
    registerWorkspace({
        id: "folder",
        label: "Folder",
        client: createWorkspaceClient(client),
        fetch,
        fileStamp,
    });
    const changed = vi.fn();
    const controller = new AbortController();
    watchWorkspaceFile("folder", "photo.png", changed, controller.signal);
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).not.toHaveBeenCalled();
    fileStamp.mockResolvedValue("2:20");
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).toHaveBeenCalledOnce();
    server.send({ event: "change", data: { kind: "content", files: ["photo.png"] } });
    await vi.advanceTimersByTimeAsync(0);
    expect(changed).toHaveBeenCalledOnce();
    fileStamp.mockRejectedValueOnce(new Error("Replacing file"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(changed).toHaveBeenCalledTimes(2);
    controller.abort();
    expect(vi.getTimerCount()).toBe(0);
});

it("keeps reconnect listeners and sends requests only on a live socket", async () => {
    vi.useFakeTimers();
    const sockets: Socket[] = [];
    class Socket extends EventTarget {
        static OPEN = 1;
        static CONNECTING = 0;
        readyState = 0;
        sent: { id: number; op: string }[] = [];
        constructor() {
            super();
            sockets.push(this);
        }
        send(text: string) {
            this.sent.push(JSON.parse(text));
        }
        open() {
            this.readyState = 1;
            this.dispatchEvent(new Event("open"));
        }
        close() {
            this.readyState = 3;
            this.dispatchEvent(new Event("close"));
        }
    }
    vi.stubGlobal("WebSocket", Socket);
    const client = createWorkspaceClient(webSocketPort("ws://test"));
    const reload = vi.fn();
    const identify = vi.fn();
    client.opened(reload);
    client.opened(identify);
    const first = sockets[0] as Socket;
    const queued = client.request("hello");
    first.open();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(identify).toHaveBeenCalledTimes(1);
    const late = vi.fn();
    client.opened(late);
    expect(late).toHaveBeenCalledTimes(1);
    expect(first.sent).toHaveLength(1);
    first.close();
    await expect(queued).rejects.toThrow("Workspace connection closed");
    await expect(client.request("files")).rejects.toThrow("Workspace connection closed");
    await vi.advanceTimersByTimeAsync(300);
    const next = sockets[1] as Socket;
    next.open();
    expect(reload).toHaveBeenCalledTimes(2);
    expect(identify).toHaveBeenCalledTimes(2);
    expect(late).toHaveBeenCalledTimes(2);
    const fresh = client.request("hello");
    next.dispatchEvent(
        new MessageEvent("message", {
            data: JSON.stringify({ id: next.sent[0]?.id, value: "ok" }),
        }),
    );
    expect(await fresh).toBe("ok");
    expect(next.sent.map((message) => message.op)).toEqual(["hello"]);
});
