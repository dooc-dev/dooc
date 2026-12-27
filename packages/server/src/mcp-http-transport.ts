import type { IncomingMessage, ServerResponse } from "node:http";
import {
    isModernMcpRequest,
    MCP_HTTP_VERSIONS,
    MCP_VERSION,
    mcpRequestVersion,
    modernMcpError,
} from "../../workspace/src/mcp.js";
import { HttpError, readJson, sendJson } from "./http-json.js";

const NAMED: Readonly<Record<string, string>> = {
    "tools/call": "name",
    "resources/read": "uri",
};

/** Clients encode header values outside printable ASCII. */
const headerText = (value: string | string[] | undefined): string | undefined => {
    if (typeof value !== "string") return;
    const encoded = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/.exec(value)?.[1];
    return encoded === undefined ? value : Buffer.from(encoded, "base64").toString("utf8");
};

/** Proxies route on headers, so they must agree with the body that is executed. */
const headerMismatch = (
    headers: IncomingMessage["headers"],
    message: Record<string, unknown>,
): string | undefined => {
    if (headers["mcp-protocol-version"] !== mcpRequestVersion(message))
        return "MCP-Protocol-Version";
    if (headers["mcp-method"] !== message.method) return "Mcp-Method";
    const field = NAMED[String(message.method)];
    const params = message.params as Record<string, unknown>;
    if (field && headerText(headers["mcp-name"]) !== params[field]) return "Mcp-Name";
};

export const serveMcpHttp = async (
    req: IncomingMessage,
    res: ServerResponse,
    execute: (message: unknown) => Promise<object | undefined>,
    limit: number,
): Promise<void> => {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        sendJson(res, 405);
        return;
    }
    if (req.headers["content-type"]?.split(";")[0]?.trim() !== "application/json") {
        sendJson(res, 415);
        return;
    }
    const accept = req.headers.accept ?? "";
    if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
        sendJson(res, 406);
        return;
    }
    const version = req.headers["mcp-protocol-version"];
    try {
        const message = await readJson(req, limit);
        if (res.destroyed) return;
        if (
            message &&
            typeof message === "object" &&
            "jsonrpc" in message &&
            message.jsonrpc === "2.0" &&
            "id" in message &&
            ["string", "number"].includes(typeof message.id) &&
            !("method" in message) &&
            ("result" in message || "error" in message)
        ) {
            sendJson(res, 202);
            return;
        }
        const request = !!message && typeof message === "object" && "id" in message;
        const modern = request && (version === MCP_VERSION || isModernMcpRequest(message));
        if (modern) {
            const mismatch = headerMismatch(req.headers, message as Record<string, unknown>);
            const error =
                mcpRequestVersion(message) !== undefined && mismatch
                    ? { code: -32020, message: `Header mismatch: ${mismatch}` }
                    : modernMcpError(message);
            if (error) {
                sendJson(res, 400, { jsonrpc: "2.0", id: message.id, error });
                return;
            }
        } else if (
            version !== undefined &&
            version !== MCP_VERSION &&
            (typeof version !== "string" || !MCP_HTTP_VERSIONS.includes(version))
        ) {
            sendJson(res, 400, {
                error: "Unsupported MCP protocol version",
                supported: [MCP_VERSION, ...MCP_HTTP_VERSIONS],
            });
            return;
        }
        const result = await execute(message);
        const missing =
            modern && (result as { error?: { code?: number } } | undefined)?.error?.code === -32601;
        sendJson(res, result === undefined ? 202 : missing ? 404 : 200, result);
    } catch (error) {
        sendJson(
            res,
            error instanceof HttpError ? error.status : 500,
            error instanceof HttpError && error.status === 400
                ? { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }
                : { error: error instanceof HttpError ? error.message : "MCP request failed" },
        );
    }
};
