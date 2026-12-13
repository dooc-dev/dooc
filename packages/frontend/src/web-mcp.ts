import { type WorkspaceConnection, workspaceConnection } from "../../workspace/src/connection.js";
import { describeMcpTool, type Tool, validateMcpArgs } from "../../workspace/src/mcp.js";
import { isReadOnlyMcpTool, mcpToolDefinitions } from "../../workspace/src/mcp-tools.js";
import { confirmDialog } from "./edit-dialog.js";
import { t } from "./i18n.js";
import { deleteWebMcpDocument } from "./sidebar-removal.js";

type BrowserTool = ReturnType<typeof describeMcpTool> & {
    annotations: { readOnlyHint: boolean; consequentialHint: boolean };
    execute(input: unknown, client?: { signal?: AbortSignal }): Promise<unknown>;
};
type ModelContextHost = {
    modelContext?: {
        registerTool(tool: BrowserTool, options: { signal: AbortSignal }): void | Promise<void>;
    };
};

let detach: (() => void) | undefined;

function browserTool(
    name: string,
    tool: Omit<Tool, "run">,
    connection: WorkspaceConnection,
    lifetime: AbortSignal,
): BrowserTool {
    const deleting = name === "delete_doc" || name === "delete_figure" || name === "delete_font";
    return {
        ...describeMcpTool(name, tool),
        annotations: { readOnlyHint: isReadOnlyMcpTool(name), consequentialHint: deleting },
        async execute(input, client) {
            try {
                const signal = client?.signal
                    ? AbortSignal.any([lifetime, client.signal])
                    : lifetime;
                signal.throwIfAborted();
                if (workspaceConnection() !== connection)
                    throw new Error("The active workspace changed.");
                const args = validateMcpArgs(tool, input ?? {});
                if (name === "delete_doc")
                    return await deleteWebMcpDocument(
                        connection.id,
                        String(args.id),
                        args.force === true,
                        signal,
                    );
                if (
                    deleting &&
                    !(await confirmDialog(String(args.name), t("Confirm deletion"), true, signal))
                )
                    throw new Error("Deletion cancelled.");
                return await connection.client.request("mcp", { name, args }, signal);
            } catch (error) {
                return { error: error instanceof Error ? error.message : String(error) };
            }
        },
    };
}

export function detachWebMcp(): void {
    detach?.();
    detach = undefined;
}

export function attachWebMcp(readOnly: boolean): boolean {
    detachWebMcp();
    const context =
        (document as Document & ModelContextHost).modelContext ??
        (navigator as Navigator & ModelContextHost).modelContext;
    if (!context?.registerTool) return false;

    const listeners = new AbortController();
    let active: WorkspaceConnection | undefined;
    let registration: AbortController | undefined;
    const bind = (connection?: WorkspaceConnection) => {
        if (active === connection) return;
        registration?.abort();
        active = connection;
        if (!connection || !(connection.serverWebMcp || connection.webMcpLifetime)) return;
        const owner = new AbortController();
        registration = owner;
        const lifetime = connection.webMcpLifetime
            ? AbortSignal.any([owner.signal, connection.webMcpLifetime])
            : owner.signal;
        if (lifetime.aborted) return;
        const catalog = mcpToolDefinitions(
            readOnly || !!connection.readOnly || !!connection.revision,
            true,
        );
        const registrations = Array.from(catalog, async ([name, tool]) =>
            context.registerTool(browserTool(name, tool, connection, lifetime), {
                signal: lifetime,
            }),
        );
        void Promise.all(registrations).catch((error: unknown) => {
            if (lifetime.aborted) return;
            owner.abort();
            console.error("Could not register workspace WebMCP tools", error);
        });
    };
    const sync = () => bind(workspaceConnection());
    const options = { signal: listeners.signal };
    window.addEventListener("dooc:workspace-selected", sync, options);
    window.addEventListener("pagehide", () => bind(undefined), options);
    window.addEventListener("pageshow", sync, options);
    detach = () => {
        listeners.abort();
        bind(undefined);
    };
    sync();
    return true;
}
