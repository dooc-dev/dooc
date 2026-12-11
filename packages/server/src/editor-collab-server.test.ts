import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { PresenceEvent } from "../../workspace/src/editor-presence.js";
import { startEditorCollabServer } from "./editor-collab-server.js";

const origin = "https://editor.example";
const room = "/presence/handbook";
const otherRoom = "/presence/notes";
const token = "test-presence-token";
const state = { name: "Aya", document: "c".repeat(64), status: "viewing" };
let relay: Awaited<ReturnType<typeof startEditorCollabServer>>;
let base: string;

beforeEach(async () => {
    relay = await startEditorCollabServer({ port: 0, origins: [origin], token });
    base = `ws://127.0.0.1:${(relay.server.address() as AddressInfo).port}`;
});
afterEach(() => relay.close());

const join = async (path: string) => {
    const ws = new WebSocket(base + path, { origin });
    const events: PresenceEvent[] = [];
    await once(ws, "open");
    const ready = nextEvent(ws);
    ws.send(JSON.stringify({ type: "auth", token }));
    expect(await ready).toEqual({ type: "ready" });
    ws.on("message", (data) => events.push(JSON.parse(data.toString())));
    return { ws, events };
};
const nextEvent = async (ws: WebSocket): Promise<PresenceEvent> => {
    const [data] = await once(ws, "message");
    return JSON.parse(data.toString());
};

it("announces joins and leaves and forwards only live presence in the same room", async () => {
    const first = await join(room);
    const isolated = await join(otherRoom);
    first.ws.send(JSON.stringify({ ...state, name: "Old display name" }));
    const acknowledged = once(first.ws, "pong");
    first.ws.ping();
    await acknowledged;

    const joined = nextEvent(first.ws);
    const second = await join(room);
    expect(await joined).toEqual({ type: "join" });
    const update = nextEvent(second.ws);
    first.ws.send(JSON.stringify(state));
    const presence = await update;
    expect(presence).toEqual({ type: "presence", id: expect.any(String), state });
    const left = nextEvent(second.ws);
    first.ws.close();
    expect(await left).toEqual({ type: "leave", id: (presence as { id: string }).id });
    expect(second.events).toHaveLength(2);
    expect(isolated.events).toEqual([]);
});

it("rejects other origins, tokens in URLs and requests for workspace routes", async () => {
    for (const [path, source] of [
        [room, "https://other.example"],
        [room, "null"],
        ["/presence?token=secret", origin],
        ["/server", origin],
    ] as const) {
        const ws = new WebSocket(base + path, { origin: source });
        await expect(once(ws, "open")).rejects.toThrow("403");
    }
});

it("admits participants only after authenticating and never relays credentials", async () => {
    const viewer = await join(room);
    for (const payload of [
        state,
        { type: "auth", token: "incorrect" },
        { type: "auth", token, extra: "data" },
    ]) {
        const ws = new WebSocket(base + room, { origin });
        await once(ws, "open");
        const closed = once(ws, "close");
        ws.send(JSON.stringify(payload));
        expect((await closed)[0]).toBe(4401);
    }
    const joined = nextEvent(viewer.ws);
    const peer = await join(room);
    expect(await joined).toEqual({ type: "join" });
    const delivered = nextEvent(viewer.ws);
    peer.ws.send(JSON.stringify(state));
    await delivered;
    expect(viewer.events.map(({ type }) => type)).toEqual(["join", "presence"]);
    expect(JSON.stringify(viewer.events)).not.toContain(token);
});

it("rejects extra fields, document content, binary data and oversized messages before forwarding", async () => {
    const viewer = await join(room);
    const invalid: [string | Buffer, number][] = [
        [JSON.stringify({ ...state, content: "a draft" }), 1008],
        [JSON.stringify({ ...state, document: "a local file path" }), 1008],
        [JSON.stringify({ type: "leave", id: "another participant" }), 1008],
        [JSON.stringify({ ...state, name: "a\nb" }), 1008],
        ["{", 1007],
        [Buffer.from(JSON.stringify(state)), 1003],
        ["x".repeat(2100), 1009],
    ];
    for (const [payload, code] of invalid) {
        const { ws } = await join(room);
        const closed = once(ws, "close");
        ws.send(payload);
        expect((await closed)[0]).toBe(code);
    }
    expect(viewer.events.some((event) => event.type === "presence")).toBe(false);
});
