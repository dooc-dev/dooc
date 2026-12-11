import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { workspaceConnection, workspaceId } from "../../workspace/src/connection.js";
import {
    type EditorCollabSettings,
    type EditorPresence,
    isPresenceEvent,
    type PresenceAuth,
    presenceServerUrl,
    validPresenceName,
    validPresenceToken,
} from "../../workspace/src/editor-presence.js";
import { showDialog } from "./edit-dialog.js";
import { t } from "./i18n.js";

declare global {
    interface Window {
        doocEditorCollab?: (workspace: {
            id: string;
            label?: string;
            manifest?: string;
        }) => EditorCollabSettings | undefined | Promise<EditorCollabSettings | undefined>;
    }
}

const serverAddress = (value: string): string | undefined => {
    try {
        return presenceServerUrl(value);
    } catch {
        return undefined;
    }
};

const joinRoom = (
    { url, name, token }: Required<EditorCollabSettings>,
    documentKey: () => string,
    indicator: HTMLElement,
) => {
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const peers = new Map<string, EditorPresence>();
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let idle: number | undefined;
    let delay = 500;
    let key: string;
    let state: EditorPresence;
    let connection: "connecting" | "online" | "offline" | "unauthorized" = "connecting";

    const render = () => {
        const names = [...peers.values()]
            .filter((peer) => peer.document === state.document)
            .map((peer) =>
                t(peer.status === "editing" ? "{name} is editing" : "{name} is viewing", {
                    name: peer.name,
                }),
            );
        const messages = {
            offline: "Presence disconnected. Reconnecting…",
            connecting: "Connecting to the presence room…",
            unauthorized:
                "Presence authentication failed. Check your access token in View settings.",
        };
        const text =
            connection === "online"
                ? names.join(" · ") || t("No other editors on this document")
                : t(messages[connection]);
        indicator.hidden = false;
        if (indicator.textContent !== text) indicator.textContent = text;
    };
    const announce = () => {
        if (connection === "online" && socket?.readyState === WebSocket.OPEN)
            socket.send(JSON.stringify(state));
    };
    const refresh = () => {
        const next = documentKey();
        if (next === key) return;
        key = next;
        clearTimeout(idle);
        const document = bytesToHex(
            sha256(new TextEncoder().encode(JSON.stringify([new URL(url).pathname, key]))),
        );
        state = { name, document, status: "viewing" };
        announce();
        render();
    };
    const setStatus = (status: EditorPresence["status"]) => {
        if (state.status === status) return;
        state.status = status;
        announce();
    };
    const reconnect = () => {
        peers.clear();
        connection = "offline";
        render();
        retry = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 10_000);
    };
    function connect() {
        let ws: WebSocket;
        try {
            ws = new WebSocket(url);
        } catch {
            reconnect();
            return;
        }
        socket = ws;
        ws.onopen = () => {
            if (ws !== socket) return;
            ws.send(JSON.stringify({ type: "auth", token } satisfies PresenceAuth));
        };
        ws.onmessage = ({ data }) => {
            if (ws !== socket || typeof data !== "string" || data.length > 2048) return;
            let event: unknown;
            try {
                event = JSON.parse(data);
            } catch {
                return;
            }
            if (!isPresenceEvent(event)) return;
            if (event.type === "ready") {
                delay = 500;
                connection = "online";
                announce();
            } else if (connection !== "online") return;
            else if (event.type === "join") return announce();
            else if (event.type === "leave") peers.delete(event.id);
            else peers.set(event.id, event.state);
            render();
        };
        ws.onclose = ({ code }) => {
            if (ws !== socket) return;
            socket = undefined;
            if (code === 4401) {
                peers.clear();
                connection = "unauthorized";
                render();
                return;
            }
            reconnect();
        };
    }
    refresh();
    connect();
    const onEdit = ({ target }: Event) => {
        if (
            !(target instanceof Element) ||
            !target.closest("#cm .cm-content, #file-editor, #fm") ||
            document.body.dataset.versionReadOnly === "true"
        )
            return;
        setStatus("editing");
        clearTimeout(idle);
        idle = window.setTimeout(() => setStatus("viewing"), 3000);
    };
    document.addEventListener("beforeinput", onEdit, { capture: true, signal });
    document.addEventListener("input", onEdit, { capture: true, signal });
    window.addEventListener("blur", () => setStatus("viewing"), { signal });
    document.addEventListener("docs:ui-language", render, { signal });
    document.addEventListener("dooc:document-changed", refresh, { signal });

    return {
        refresh,
        leave() {
            lifetime.abort();
            clearTimeout(idle);
            clearTimeout(retry);
            const previous = socket;
            socket = undefined;
            previous?.close();
            peers.clear();
            indicator.hidden = true;
            indicator.textContent = "";
        },
    };
};

export const mountEditorPresence = (documentKey: () => string): (() => void) => {
    const open = document.querySelector<HTMLButtonElement>("#editor-presence");
    const indicator = document.getElementById("editor-presence-status");
    if (!open || !indicator) return () => {};
    let settings: EditorCollabSettings = {};
    let room: ReturnType<typeof joinRoom> | undefined;
    let dialog: AbortController | undefined;
    let initialized: string | undefined;
    let generation = 0;

    const reset = () => {
        generation++;
        dialog?.abort();
        room?.leave();
        room = undefined;
        settings = { url: globalThis.__doocClientSettings?.collabUrl };
        indicator.hidden = true;
        indicator.textContent = "";
    };
    const join = (config: Required<EditorCollabSettings>) => {
        room?.leave();
        settings = config;
        room = joinRoom(config, documentKey, indicator);
    };
    const load = async () => {
        const id = workspaceId();
        if (id === initialized) return;
        reset();
        initialized = id;
        if (!window.doocEditorCollab) return;
        const request = generation;
        const workspace = workspaceConnection(id);
        try {
            const supplied = await window.doocEditorCollab({
                id,
                label: workspace?.label,
                manifest: workspace?.manifest,
            });
            if (request !== generation || !supplied) return;
            const url = serverAddress(supplied.url ?? settings.url ?? "");
            const name = supplied.name?.trim();
            const token = url ? supplied.token : undefined;
            settings = { url: url ?? supplied.url ?? settings.url, name, token };
            if (url && validPresenceName(name) && validPresenceToken(token))
                join({ url, name, token });
        } catch {
            if (request !== generation) return;
            indicator.hidden = false;
            indicator.textContent = t(
                "Could not load presence settings. Open View settings to connect.",
            );
        }
    };
    const leaveWorkspace = () => {
        initialized = undefined;
        reset();
    };
    window.addEventListener("dooc:workspace-selected", leaveWorkspace);
    document.addEventListener("dooc:workspace-changed", load);
    document.addEventListener("dooc:workspace-closed", (event) => {
        if ((event as CustomEvent<string>).detail === initialized) leaveWorkspace();
    });
    window.addEventListener("pagehide", leaveWorkspace);
    window.addEventListener("pageshow", load);
    void load();
    open.onclick = async () => {
        generation++;
        dialog = new AbortController();
        const workspace = workspaceId();
        const body = document.createElement("div");
        body.className = "history-dialog presence-fields";
        const field = (label: string, value: string, type: string) => {
            const wrapper = document.createElement("label");
            const input = document.createElement("input");
            input.type = type;
            input.value = value;
            input.required = true;
            input.oninput = () => input.setCustomValidity("");
            wrapper.append(t(label), input);
            body.append(wrapper);
            return input;
        };
        const address = field(
            "Presence server URL",
            settings.url ?? "ws://localhost:3001/presence",
            "url",
        );
        address.spellcheck = false;
        const token = field("Access token", settings.token ?? "", "password");
        token.autocomplete = "off";
        token.maxLength = 512;
        const name = field("Your name", settings.name ?? "", "text");
        name.maxLength = 64;
        address.addEventListener("input", () => {
            if (token.value === settings.token && serverAddress(address.value) !== settings.url)
                token.value = "";
        });
        const valid = () => {
            address.setCustomValidity(
                serverAddress(address.value)
                    ? ""
                    : t("Enter a secure server URL or a loopback address."),
            );
            token.setCustomValidity(
                validPresenceToken(token.value) ? "" : t("Enter an access token."),
            );
            name.setCustomValidity(
                validPresenceName(name.value.trim()) ? "" : t("Enter a display name."),
            );
            return address.reportValidity() && token.reportValidity() && name.reportValidity();
        };
        const answer = await showDialog(
            t("Editor presence"),
            body,
            [
                { value: "", label: t("Cancel") },
                ...(room ? [{ value: "leave", label: t("Leave room") }] : []),
                { value: "join", label: t("Connect"), valid },
            ],
            dialog.signal,
        );
        dialog = undefined;
        if (workspace !== workspaceId()) return;
        if (answer === "leave") reset();
        if (answer === "join")
            join({
                url: presenceServerUrl(address.value),
                name: name.value.trim(),
                token: token.value,
            });
    };
    return () => room?.refresh();
};
