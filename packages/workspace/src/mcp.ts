export type Args = Record<string, unknown>;

export interface Property {
    type: string | string[];
    description?: string;
    enum?: readonly string[];
    items?: Property;
    minimum?: number;
}

export interface Tool {
    description: string;
    props: Record<string, Property>;
    required?: string[];
    run: (a: Args) => unknown;
}

export const describeMcpTool = (name: string, tool: Omit<Tool, "run">) => ({
    name,
    description: tool.description,
    inputSchema: {
        type: "object" as const,
        properties: tool.props,
        required: tool.required ?? [],
        additionalProperties: false,
    },
});

/** The stateless revision: each request names its version in _meta. */
export const MCP_VERSION = "2026-07-28";
/** Revisions that open with initialize. */
export const MCP_HTTP_VERSIONS = ["2025-03-26", "2025-06-18", "2025-11-25"];

const META = "io.modelcontextprotocol/";
const SERVER_INFO = { name: "dooc", version: "0" };
const LIST_TTL_MS = 300_000;
/** Workspace files can change at any time, so clients must revalidate them. */
const CACHE_TTL_MS: Readonly<Record<string, number>> = {
    "server/discover": LIST_TTL_MS,
    "tools/list": LIST_TTL_MS,
    "skills/list": 0,
    "skills/get": 0,
    "resources/list": 0,
    "resources/templates/list": 0,
    "resources/read": 0,
};

const record = (value: unknown): value is Args =>
    value !== null && typeof value === "object" && !Array.isArray(value);

const validateProperty = (name: string, value: unknown, schema: Property): void => {
    const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (
        !types.some((t) => (t === "integer" ? Number.isSafeInteger(value) : t === type)) ||
        (schema.enum && !schema.enum.includes(value as string)) ||
        (schema.minimum !== undefined && Number(value) < schema.minimum)
    )
        throw new Error(`Invalid argument: ${name}`);
    if (schema.items && Array.isArray(value))
        for (const item of value) validateProperty(name, item, schema.items);
};

export const validateMcpArgs = (tool: Omit<Tool, "run">, args: unknown): Args => {
    if (!record(args)) throw new Error("Tool arguments must be an object");
    for (const name of tool.required ?? [])
        if (!Object.hasOwn(args, name)) throw new Error(`Missing argument: ${name}`);
    for (const [name, value] of Object.entries(args)) {
        if (!Object.hasOwn(tool.props, name)) throw new Error(`Unknown argument: ${name}`);
        const schema = tool.props[name];
        if (schema) validateProperty(name, value, schema);
    }
    return args;
};

export const callMcpTool = (
    tools: Record<string, Tool>,
    name: unknown,
    args: unknown = {},
): unknown => {
    if (typeof name !== "string" || !Object.hasOwn(tools, name)) throw new Error("Unknown tool");
    const tool = tools[name];
    if (!tool) throw new Error("Unknown tool");
    return tool.run(validateMcpArgs(tool, args));
};

const requestMeta = (msg: unknown): Args | undefined =>
    record(msg) && record(msg.params) && record(msg.params._meta) ? msg.params._meta : undefined;

/** Only the two discovery requests identify a client for connection setup. */
export const mcpDiscoveryClient = (msg: unknown): string | undefined => {
    if (!record(msg) || !record(msg.params)) return;
    if (msg.method !== "server/discover" && msg.method !== "initialize") return;
    const client =
        msg.method === "server/discover"
            ? requestMeta(msg)?.[`${META}clientInfo`]
            : msg.params.clientInfo;
    if (record(client) && typeof client.name === "string") return client.name;
};

export const mcpRequestVersion = (msg: unknown): unknown =>
    requestMeta(msg)?.[`${META}protocolVersion`];

export const isModernMcpRequest = (msg: unknown): msg is Args =>
    record(msg) && (msg.method === "server/discover" || mcpRequestVersion(msg) !== undefined);

/** Check the metadata that replaces the initialize handshake. */
export const modernMcpError = (
    msg: unknown,
    versions: readonly string[] = MCP_HTTP_VERSIONS,
): { code: number; message: string; data?: object } | undefined => {
    const requested = mcpRequestVersion(msg);
    if (typeof requested !== "string")
        return { code: -32602, message: `_meta requires ${META}protocolVersion` };
    if (requested !== MCP_VERSION)
        return {
            code: -32022,
            message: "Unsupported protocol version",
            data: { supported: [MCP_VERSION, ...versions.toReversed()], requested },
        };
    if (!record(requestMeta(msg)?.[`${META}clientCapabilities`]))
        return { code: -32602, message: `_meta requires ${META}clientCapabilities` };
};

/** One request → response (undefined for notifications). */
export const handleRpc = async (
    tools: Record<string, Tool>,
    msg: unknown,
    versions = ["2024-11-05", ...MCP_HTTP_VERSIONS],
): Promise<object | undefined> => {
    const error = (code: number, message: string) => ({
        jsonrpc: "2.0",
        id:
            record(msg) && (typeof msg.id === "string" || typeof msg.id === "number")
                ? msg.id
                : null,
        error: { code, message },
    });
    if (
        !record(msg) ||
        msg.jsonrpc !== "2.0" ||
        typeof msg.method !== "string" ||
        (msg.id !== undefined && typeof msg.id !== "string" && typeof msg.id !== "number")
    )
        return error(-32600, "invalid request");
    if (msg.id === undefined) {
        return undefined;
    }
    if (msg.params !== undefined && !record(msg.params)) return error(-32602, "invalid params");
    const params = (msg.params ?? {}) as Args;
    const modern = isModernMcpRequest(msg);
    if (modern) {
        const invalid = modernMcpError(msg, versions);
        if (invalid) return { jsonrpc: "2.0", id: msg.id, error: invalid };
        // The stateless revision has no handshake or connection to keep alive.
        if (msg.method === "initialize" || msg.method === "ping")
            return error(-32601, "method not found");
    }
    const ttlMs = CACHE_TTL_MS[msg.method];
    const reply = (result: object) => ({
        jsonrpc: "2.0",
        id: msg.id,
        result: modern
            ? {
                  ...result,
                  resultType: "complete",
                  ...(ttlMs === undefined ? {} : { ttlMs, cacheScope: "private" }),
                  _meta: { [`${META}serverInfo`]: SERVER_INFO },
              }
            : result,
    });
    const capabilities = {
        tools: {},
        ...(Object.hasOwn(tools, "skills")
            ? { resources: {}, extensions: { [`${META}skills`]: {} } }
            : {}),
    };
    switch (msg.method) {
        case "server/discover":
            return reply({
                supportedVersions: [MCP_VERSION, ...versions.toReversed()],
                capabilities,
            });
        case "initialize":
            return reply({
                protocolVersion: versions.includes(String(params.protocolVersion))
                    ? params.protocolVersion
                    : "2025-11-25",
                capabilities,
                serverInfo: SERVER_INFO,
            });
        case "ping":
            return reply({});
        case "skills/list":
        case "skills/get":
        case "resources/list":
        case "resources/templates/list":
        case "resources/read": {
            if (!Object.hasOwn(tools, "skills")) return error(-32601, "method not found");
            if (params.cursor !== undefined) return error(-32602, "unknown cursor");
            if (msg.method === "resources/templates/list") return reply({ resourceTemplates: [] });
            const action =
                msg.method === "skills/get"
                    ? "get"
                    : msg.method === "resources/read"
                      ? "read"
                      : "list";
            if (action !== "list" && (typeof params.uri !== "string" || !params.uri))
                return error(-32602, "a resource URI is required");
            try {
                const result = await callMcpTool(tools, "skills", {
                    action,
                    ...(action === "list" ? {} : { uri: params.uri }),
                });
                if (!record(result)) return error(-32603, "invalid skill response");
                if (typeof result.error === "string")
                    return error(result.status === 404 ? -32602 : -32603, result.error);
                if (msg.method === "resources/list") {
                    const skills = result.skills as {
                        uri: string;
                        frontmatter: { name: string; description: string };
                    }[];
                    return reply({
                        resources: skills.map((skill) => ({
                            uri: skill.uri,
                            name: skill.frontmatter.name,
                            description: skill.frontmatter.description,
                            mimeType: "text/markdown",
                        })),
                    });
                }
                return reply(result);
            } catch (e) {
                return error(-32603, e instanceof Error ? e.message : String(e));
            }
        }
        case "tools/list":
            return reply({
                tools: Object.entries(tools).map(([name, tool]) => describeMcpTool(name, tool)),
            });
        case "tools/call": {
            if (typeof params.name !== "string" || !Object.hasOwn(tools, params.name))
                return error(-32602, "unknown tool");
            let result: unknown;
            try {
                result = await callMcpTool(tools, params.name, params.arguments);
            } catch (e) {
                result = { error: e instanceof Error ? e.message : String(e) };
            }
            return reply({
                content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
                isError: !!result && typeof result === "object" && "error" in result,
            });
        }
        default:
            return {
                jsonrpc: "2.0",
                id: msg.id,
                error: { code: -32601, message: "method not found" },
            };
    }
};
