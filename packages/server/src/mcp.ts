// Node adapters for the shared MCP tool catalog and JSON-RPC dispatcher.
import { existsSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { createInterface } from "node:readline";
import type { CompileOptions } from "../../engine/src/compiler/compile.js";
import { addProjectFont } from "../../engine/src/compiler/fonts.js";
import { manifestFile, writeManifest } from "../../engine/src/compiler/manifest.js";
import { isOpError } from "../../engine/src/compiler/ops.js";
import type { ProjectSkill } from "../../engine/src/compiler/skills.js";
import { textfilePath } from "../../engine/src/compiler/textfile.js";
import { createMcpOperations } from "../../frontend/src/mcp-operations.js";
import type { GitOrigin } from "../../workspace/src/git-types.js";
import { parsePerson } from "../../workspace/src/history.js";
import { type Args, handleRpc, mcpDiscoveryClient } from "../../workspace/src/mcp.js";
import { createMcpTools } from "../../workspace/src/mcp-tools.js";
import { buildBundle } from "./build.js";
import { outputFile, writeBuildOutput } from "./build-output.js";
import { registerCodexSkills } from "./codex-skills.js";
import { createGitHandler, validateGitOrigin } from "./git.js";
import { folderHistory, gitHistory, workspaceHistory } from "./history.js";
import { prepareDocumentSources } from "./remote-manifests.js";

export { handleRpc, MCP_HTTP_VERSIONS } from "../../workspace/src/mcp.js";
export interface McpOptions extends CompileOptions {
    gitOrigin?: GitOrigin;
    readOnly?: boolean;
    /** Offered with the project's own skills, which win when names match. */
    bundledSkills?: readonly ProjectSkill[];
}
export const createTools = (root: string, options: McpOptions = {}) => {
    const origin = options.gitOrigin && validateGitOrigin(options.gitOrigin);
    const git = createGitHandler(root, () => origin);
    const optStr = (v: unknown): string | undefined =>
        typeof v === "string" && v !== "" ? v : undefined;
    const operations: Record<string, (args: Args) => unknown> = {
        ...createMcpOperations(root, options),
        build: async (a) => {
            if (a.format !== "html" && a.format !== "zip")
                throw new Error("build format must be html | zip");
            const file = relative(root, outputFile(root, a.format)).replaceAll("\\", "/");
            const bundle = await buildBundle(root, {
                format: a.format,
                urlPreview: (a.url_preview ?? (a.mode === "live" ? "network" : "embed")) as
                    | "embed"
                    | "network",
                mode: a.mode as "static" | "live" | undefined,
                auth: a.auth as "external" | undefined,
                sourceUrl: a.source_url as string | undefined,
                download: a.download as "easy" | "normal" | "block" | undefined,
                split: a.split as boolean | undefined,
                compress: a.compress as boolean | undefined,
                maxFileSize: a.max_file_size as string | number | undefined,
                maxBuildSize: a.max_build_size as string | number | undefined,
                warningsAsErrors: a.warnings_as_errors as boolean | undefined,
                previews: options.previews,
            });
            const path = textfilePath(root, file);
            writeBuildOutput(path, bundle);
            bundle.commitVersion?.();
            return {
                file,
                path,
                bytes: bundle.bytes ?? Buffer.byteLength(bundle.data),
                ...(bundle.files
                    ? {
                          files: [...bundle.files].map(([file, data]) => ({
                              file,
                              bytes: data.length,
                          })),
                      }
                    : {}),
                docs: bundle.docs,
                ...(bundle.version ? { version: bundle.version } : {}),
                ...(bundle.revision ? { revision: bundle.revision } : {}),
                ...(bundle.warnings?.length ? { warnings: bundle.warnings } : {}),
                url_preview: a.url_preview ?? (a.mode === "live" ? "network" : "embed"),
            };
        },
        add_font: (a) => ({ file: addProjectFont(root, a.path as string) }),
        git: git,
        history: async (a) => {
            const user = optStr(a.user);
            if (a.action === "snapshot") {
                const message = optStr(a.message)?.trim();
                if (!message) throw new Error("A snapshot needs a message");
                return workspaceHistory(root).snapshot(
                    message,
                    user ? { author: parsePerson({ name: user }) } : undefined,
                );
            }
            const name = user?.toLowerCase();
            const stores = { git: gitHistory(root), dooc: folderHistory(root) };
            // shortcut: filters the newest 200 commits, page through git log when a user's older edits are needed.
            const snapshots = (
                await Promise.all(
                    (["git", "dooc"] as const)
                        .filter((source) => !a.source || a.source === source)
                        .map(async (source) =>
                            (await stores[source].list()).map((s) => ({ source, ...s })),
                        ),
                )
            )
                .flat()
                .filter(
                    (s) =>
                        !name ||
                        [s.author, ...(s.coAuthors ?? [])].some(
                            (person) => person?.toLowerCase() === name,
                        ),
                )
                .sort((x, y) => Date.parse(y.time) - Date.parse(x.time));
            return { snapshots };
        },
    };
    return createMcpTools(async (name, args) => {
        await prepareDocumentSources(root);
        // Start a new project in the format dooc init writes, which keeps document titles.
        const manifest = join(root, manifestFile(root));
        const created = name === "add_doc" && !existsSync(manifest);
        if (created) writeManifest(root, [], { format: "document" });
        let added = false;
        try {
            const result = await operations[name]?.(args);
            added = !isOpError(result);
            return result;
        } finally {
            if (created && !added) rmSync(manifest, { force: true });
        }
    }, options.readOnly);
};

export const startMcp = async (
    root: string | (() => Promise<string>),
    options: McpOptions = {},
    signal?: AbortSignal,
): Promise<void> => {
    let currentRoot = typeof root === "string" ? root : "";
    let tools = currentRoot ? createTools(currentRoot, options) : undefined;
    let pendingSkills = options.bundledSkills;
    // Process requests in order so asynchronous builds and Git mutations cannot race edits.
    for await (const line of createInterface({ input: process.stdin, signal })) {
        if (signal?.aborted) break;
        if (line.trim() === "") {
            continue;
        }
        let msg: unknown;
        try {
            msg = JSON.parse(line);
        } catch {
            process.stdout.write(
                `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })}\n`,
            );
            continue;
        }
        const nextRoot = typeof root === "string" ? root : await root();
        if (!tools || nextRoot !== currentRoot) {
            currentRoot = nextRoot;
            tools = createTools(currentRoot, options);
        }
        const res = await handleRpc(tools, msg);
        if (res) {
            if (
                pendingSkills &&
                "result" in res &&
                mcpDiscoveryClient(msg) === "codex-mcp-client"
            ) {
                registerCodexSkills(pendingSkills);
                pendingSkills = undefined;
            }
            process.stdout.write(`${JSON.stringify(res)}\n`);
        }
    }
};
