export const presencePath = /^\/presence(?:\/[A-Za-z0-9_-]{1,128})?$/;
export const presenceServerUrl = (value: string): string => {
    const url = new URL(value);
    if (url.protocol === "https:") url.protocol = "wss:";
    if (url.protocol === "http:") url.protocol = "ws:";
    if (url.pathname === "/") url.pathname = "/presence";
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
        !(url.protocol === "wss:" || (url.protocol === "ws:" && loopback)) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
    )
        throw new Error(
            "Use a secure presence server URL without credentials, query or fragment. Loopback also accepts ws://.",
        );
    return url.href;
};

export interface EditorCollabSettings {
    url?: string;
    token?: string;
    name?: string;
}
export const validPresenceToken = (value: unknown): value is string =>
    typeof value === "string" && /^[\x21-\x7e]{1,512}$/.test(value);
const isIdentifier = (value: unknown): value is string =>
    typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

export interface PresenceAuth {
    type: "auth";
    token: string;
}

export const isPresenceAuth = (value: unknown): value is PresenceAuth => {
    if (!value || typeof value !== "object" || Object.keys(value).length !== 2) return false;
    const auth = value as Partial<PresenceAuth>;
    return auth.type === "auth" && validPresenceToken(auth.token);
};

export interface EditorPresence {
    name: string;
    document: string;
    status: "viewing" | "editing";
}

export type PresenceEvent =
    | { type: "ready" }
    | { type: "join" }
    | { type: "presence"; id: string; state: EditorPresence }
    | { type: "leave"; id: string };

export const validPresenceName = (value: unknown): value is string =>
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 64 &&
    value === value.trim() &&
    !/\p{Cc}/u.test(value);

export const isEditorPresence = (value: unknown): value is EditorPresence => {
    if (!value || typeof value !== "object" || Object.keys(value).length !== 3) return false;
    const state = value as Partial<EditorPresence>;
    return (
        validPresenceName(state.name) &&
        isIdentifier(state.document) &&
        (state.status === "viewing" || state.status === "editing")
    );
};

export const isPresenceEvent = (value: unknown): value is PresenceEvent => {
    if (!value || typeof value !== "object" || !("type" in value)) return false;
    if (value.type === "ready" || value.type === "join") return true;
    if (!("id" in value) || typeof value.id !== "string") return false;
    return (
        value.type === "leave" ||
        (value.type === "presence" && "state" in value && isEditorPresence(value.state))
    );
};
