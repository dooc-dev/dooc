import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { type WebSocket, WebSocketServer } from "ws";
import {
    isEditorPresence,
    isPresenceAuth,
    type PresenceEvent,
    presencePath,
    validPresenceToken,
} from "../../workspace/src/editor-presence.js";
import { collabOptions, commandHelp } from "./cli-help.js";
import { clientOrigin } from "./client-origin.js";

export const startEditorCollabServer = async ({
    host = "127.0.0.1",
    port = 3001,
    origins = ["http://localhost:3000"],
    token,
}: {
    host?: string;
    port?: number;
    origins?: string[];
    token: string | undefined;
}) => {
    if (!validPresenceToken(token))
        throw new Error(
            "Set DOOC_EDITOR_COLLAB_TOKEN to an access token of 1–512 visible ASCII characters.",
        );
    const digest = (value: string) => createHash("sha256").update(value).digest();
    const credential = digest(token);
    const allowed = new Set(
        origins.map((origin) => (origin === "null" ? origin : clientOrigin(origin))),
    );
    const rooms = new Map<string, Set<WebSocket>>();
    const alive = new WeakSet<WebSocket>();
    const sockets = new WebSocketServer({
        noServer: true,
        maxPayload: 2048,
    });
    const server = createServer((_request, response) => response.writeHead(404).end());
    server.on("upgrade", (request, socket, head) => {
        const workspace = request.url ?? "";
        if (!allowed.has(request.headers.origin ?? "") || !presencePath.test(workspace)) {
            socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
            return;
        }
        sockets.handleUpgrade(request, socket, head, (ws) => {
            const id = randomUUID();
            let room: Set<WebSocket> | undefined;
            const timeout = setTimeout(() => ws.close(1008, "Authentication required"), 5000);
            const broadcast = (event: PresenceEvent) => {
                if (!room) return;
                const message = JSON.stringify(event);
                for (const peer of room) {
                    if (peer === ws || peer.readyState !== peer.OPEN) continue;
                    if (peer.bufferedAmount > 64 * 1024) peer.terminate();
                    else peer.send(message);
                }
            };
            alive.add(ws);
            ws.on("pong", () => alive.add(ws));
            ws.on("error", () => ws.terminate());
            ws.on("close", () => {
                clearTimeout(timeout);
                if (!room) return;
                room.delete(ws);
                if (room.size) broadcast({ type: "leave", id });
                else rooms.delete(workspace);
            });
            ws.on("message", (data, binary) => {
                if (ws.readyState !== ws.OPEN) return;
                if (binary) return ws.close(1003, "Text messages required");
                let state: unknown;
                try {
                    state = JSON.parse(data.toString());
                } catch {
                    return ws.close(1007, "Invalid JSON");
                }
                if (!room) {
                    if (!isPresenceAuth(state) || !timingSafeEqual(credential, digest(state.token)))
                        return ws.close(4401, "Authentication failed");
                    clearTimeout(timeout);
                    room = rooms.get(workspace) ?? new Set<WebSocket>();
                    rooms.set(workspace, room);
                    room.add(ws);
                    ws.send(JSON.stringify({ type: "ready" } satisfies PresenceEvent));
                    broadcast({ type: "join" });
                    return;
                }
                if (!isEditorPresence(state)) return ws.close(1008, "Invalid presence");
                broadcast({ type: "presence", id, state });
            });
        });
    });
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
            server.off("error", reject);
            resolve();
        });
    });
    const heartbeat = setInterval(() => {
        for (const ws of sockets.clients) {
            if (!alive.delete(ws)) ws.terminate();
            else if (ws.readyState === ws.OPEN) ws.ping();
        }
    }, 30_000);
    return {
        server,
        close: () =>
            new Promise<void>((resolve, reject) => {
                clearInterval(heartbeat);
                server.close((error) => (error ? reject(error) : resolve()));
                sockets.close();
                for (const ws of sockets.clients) ws.terminate();
            }),
    };
};

export const editorCollabCommand = async (args: string[]): Promise<void> => {
    const { values } = parseArgs({
        args,
        options: collabOptions,
    });
    if (values.help) {
        console.log(commandHelp(["editor-collab-server"]));
        return;
    }
    const port = Number(values.port ?? 3001);
    if (!/^\d+$/.test(values.port ?? "3001") || port < 1 || port > 65535)
        throw new Error("Choose a port between 1 and 65535");
    const host = values.host ?? "127.0.0.1";
    await startEditorCollabServer({
        host,
        port,
        origins: values["client-origin"],
        token: process.env.DOOC_EDITOR_COLLAB_TOKEN,
    });
    console.error(`Editor presence listening on ${host} port ${port}`);
};
