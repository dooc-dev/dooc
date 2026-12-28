import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as createSecureServer } from "node:https";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
    manifestFile,
    manifestSettings,
    projectRoot,
    unconfiguredRoot,
} from "../../engine/src/compiler/manifest.js";
import type { ProjectSkill } from "../../engine/src/compiler/skills.js";
import {
    resolveVersionSelection,
    usesHashVersion,
} from "../../engine/src/compiler/version-history.js";
import { MANIFEST_FILE, serializeManifest } from "../../engine/src/core/content-metadata.js";
import { parseVersionSelection } from "../../engine/src/core/document-version.js";
import { presenceServerUrl } from "../../workspace/src/editor-presence.js";
import { validateRelayUrl } from "../../workspace/src/mcp-relay.js";
import { validateServerUrl } from "../../workspace/src/protocol.js";
import { applicationHtml, splitApplication } from "./application-html.js";
import { packageVersion } from "./assets.js";
import { writeBuildOutput } from "./build-output.js";
import {
    applicationFlags,
    applicationOptions,
    checkOptionScope,
    commandHelp,
    sharedLaunchOptions,
} from "./cli-help.js";
import { createDocumentVersions } from "./document-versions.js";
import { git } from "./git.js";
import { startMcp } from "./mcp.js";
import { createMcpHandler } from "./mcp-http.js";
import { loadReaderPlugins } from "./plugin-config.js";
import { clientShell } from "./serve.js";
import { clientAssets, staticClientHandler } from "./static-client.js";
import { terminal } from "./terminal.js";
import { gitHeadFile } from "./workspace.js";
import { attachWorkspaceServer, clientOrigin } from "./workspace-server.js";

const parseApplicationArgs = (args: string[]) =>
    parseArgs({ args, allowPositionals: true, options: applicationOptions });

const parsePort = (value: string) => {
    const port = Number(value);
    if (!/^\d+$/.test(value) || port < 1 || port > 65535)
        throw new Error("Choose a port between 1 and 65535");
    return port;
};

type LauncherDefaults = Omit<
    ReturnType<typeof parseApplicationArgs>["values"],
    "out" | "split" | "help"
>;

export interface ApplicationOptions {
    product: "editor" | "reader";
    action: "build" | "run";
    browserMcp: boolean;
    serverWebMcp: boolean;
    client: boolean;
    server: boolean;
    mcp: boolean;
    mcpTransport?: "stdio" | "http";
    mcpPort?: number;
    port: number;
    project?: string;
    out: string;
    split?: boolean;
    workspaceUrl?: string;
    collabUrl?: string;
    relayUrl?: string;
    origin: string;
    pluginModule?: string;
    repo?: string;
    tls?: { cert: string; key: string };
    shared?: string;
    versions?: string;
    previewGitDraft?: boolean;
    viewers?: "minimum" | "standard";
    bundledSkills?: readonly ProjectSkill[];
    /** Digest of the workspace and settings, so a repeated launch can recognize this one. */
    instance?: string;
}

export const parseApplicationOptions = (
    product: "editor" | "reader",
    args: string[],
    entry: "cli" | "launcher" = "cli",
    defaults: LauncherDefaults = {},
): ApplicationOptions | undefined => {
    if (entry === "cli" && product === "editor" && args[0] === "embed")
        throw new Error("Use dooc reader embed to export a document");
    const build = entry === "cli" && args[0] === "build";
    const action = build ? "build" : "run";
    const explicitAction = entry === "cli" && (build || args[0] === "run");
    const { positionals, values: supplied } = parseApplicationArgs(
        explicitAction ? args.slice(1) : args,
    );
    const values = { ...defaults, ...supplied };
    checkOptionScope(
        values,
        applicationFlags(product, build),
        entry === "launcher" ? "node start.mjs" : `dooc ${product} ${action}`,
    );
    if (values.help) return;
    if (
        values.viewers !== undefined &&
        values.viewers !== "minimum" &&
        values.viewers !== "standard"
    )
        throw new Error("--viewers must be standard or minimum");
    if (product === "reader") parseVersionSelection(values.versions ?? "latest");
    if (build && positionals.length)
        throw new Error(
            `Use dooc ${product} build [--split] [--out <file|directory>]. Select a workspace when starting the app.`,
        );
    if (positionals.length > 1) throw new Error("Supply one workspace folder or manifest");
    const [source] = positionals;
    const workspaceUrl = values["workspace-url"];
    if (workspaceUrl !== undefined && (source !== undefined || values.repo !== undefined))
        throw new Error("Choose a local folder, a Git repository, or a remote workspace");
    const mcpTransport = values["mcp-transport"];
    if (mcpTransport !== undefined && mcpTransport !== "stdio" && mcpTransport !== "http")
        throw new Error("--mcp-transport must be stdio or http");
    const mcpPort = values["mcp-port"] === undefined ? undefined : parsePort(values["mcp-port"]);

    const only =
        values.only &&
        new Set(values.only.flatMap((list) => list.split(",").map((name) => name.trim())));
    if (only && [...only].some((name) => !["client", "server", "mcp", "web-mcp"].includes(name)))
        throw new Error("--only accepts client, server, mcp and web-mcp");
    if (build && (only?.has("server") || only?.has("mcp")))
        throw new Error(
            `HTML builds support --only client or web-mcp. Use dooc ${product} run for native services.`,
        );
    const standaloneTransport = mcpTransport !== undefined && mcpPort === undefined;
    const browserMcp = only
        ? only.has("web-mcp")
        : !standaloneTransport &&
          values.shared === undefined &&
          (product === "editor" || values["relay-url"] !== undefined);
    const client = only ? only.has("client") || browserMcp : !standaloneTransport;
    const nativeRequested =
        only?.has("server") ||
        only?.has("mcp") ||
        mcpTransport !== undefined ||
        mcpPort !== undefined ||
        values.shared !== undefined ||
        values["client-origin"] !== undefined ||
        values["reader-plugins"] !== undefined;
    const project =
        source ??
        (values.repo !== undefined || (entry === "cli" && !build && nativeRequested)
            ? MANIFEST_FILE
            : undefined);
    const server =
        !build &&
        (only
            ? only.has("server") || (client && (source !== undefined || values.repo !== undefined))
            : client && project !== undefined);
    // A standalone client can only preview a folder the user opens on their device.
    const previewGitDraft =
        product === "reader" &&
        !build &&
        client &&
        (!server || entry === "cli") &&
        !browserMcp &&
        values.repo === undefined &&
        workspaceUrl === undefined &&
        values["client-origin"] === undefined &&
        values.versions === undefined;
    const mcp =
        !build && (only ? only.has("mcp") : mcpTransport !== undefined || mcpPort !== undefined);
    if (workspaceUrl !== undefined && (!client || server || mcp))
        throw new Error("--workspace-url opens a client connected to a remote file service");
    if (values["relay-url"] !== undefined && !browserMcp)
        throw new Error("--relay-url requires browser tools. Include web-mcp in --only.");
    if (mcpTransport !== undefined && !mcp)
        throw new Error("--mcp-transport requires the native mcp component");
    if (mcpPort !== undefined && (!mcp || mcpTransport === "stdio" || !(client || server)))
        throw new Error(
            "--mcp-port requires HTTP MCP alongside a client or file service. Use --only mcp --port for standalone HTTP MCP.",
        );
    const service = server || mcp;
    if ((source !== undefined || values.repo !== undefined) && !service)
        throw new Error("A local project or --repo requires the server or mcp component");
    if (values["client-origin"] !== undefined && !server)
        throw new Error("--client-origin requires a file workspace server");
    if (values["reader-plugins"] !== undefined && !service)
        throw new Error("--reader-plugins requires a local workspace service");
    if (values["collab-url"] !== undefined && !client)
        throw new Error("--collab-url requires an editor client");
    if (values.shared !== undefined && (!server || !values.shared.trim()))
        throw new Error("--shared requires an editor server and a branch name");
    if (values.shared !== undefined && mcp)
        throw new Error("Shared edits require an identified editor. Omit mcp from --only.");
    const stdioOnly = mcpTransport === "stdio" && !client && !server;
    if (
        stdioOnly &&
        [values.port, values["tls-cert"], values["tls-key"]].some((value) => value !== undefined)
    )
        throw new Error("Stdio-only MCP does not use --port or TLS options");
    const httpRun = action === "run" && !stdioOnly;
    const cert = values["tls-cert"] ?? (httpRun ? process.env.DOOC_TLS_CERT : undefined);
    const key = values["tls-key"] ?? (httpRun ? process.env.DOOC_TLS_KEY : undefined);
    if (!cert !== !key) throw new Error("--tls-cert and --tls-key must be given together");
    const port = parsePort(values.port ?? "3000");
    if (port === mcpPort) throw new Error("Choose different ports for the application and MCP");
    let out = resolve(values.out ?? `dooc-${product}${values.split ? "" : ".html"}`);
    if (build && (values.out !== undefined || values.split)) {
        const directory = statSync(out, { throwIfNoEntry: false })?.isDirectory();
        const htmlFile = !directory && /\.html?$/i.test(out);
        if (values.split && (directory === false || htmlFile))
            throw new Error("Use --out <directory> with --split");
        if (!htmlFile) out = join(out, "index.html");
    }
    return {
        product,
        action,
        browserMcp,
        serverWebMcp: browserMcp && server && values.shared === undefined,
        client,
        server,
        mcp,
        ...(mcpTransport === undefined ? {} : { mcpTransport }),
        ...(mcpPort === undefined ? {} : { mcpPort }),
        port,
        project,
        out,
        ...(values.split ? { split: true } : {}),
        workspaceUrl: workspaceUrl === undefined ? undefined : validateServerUrl(workspaceUrl),
        collabUrl:
            values["collab-url"] === undefined
                ? undefined
                : presenceServerUrl(values["collab-url"]),
        relayUrl:
            values["relay-url"] === undefined ? undefined : validateRelayUrl(values["relay-url"]),
        origin: clientOrigin(
            values["client-origin"] ?? `${cert ? "https" : "http"}://localhost:${port}`,
        ),
        pluginModule:
            values["reader-plugins"] ??
            (action === "run" && service ? process.env.DOOC_READER_PLUGINS : undefined),
        ...(values.viewers ? { viewers: values.viewers } : {}),
        ...(values.repo === undefined ? {} : { repo: values.repo }),
        ...(cert && key ? { tls: { cert: resolve(cert), key: resolve(key) } } : {}),
        ...(values.shared === undefined ? {} : { shared: values.shared }),
        ...(product === "reader" ? { versions: values.versions ?? "latest" } : {}),
        ...(previewGitDraft ? { previewGitDraft } : {}),
    };
};

const clientOptions = (options: ApplicationOptions) => ({
    readOnly: options.product === "reader",
    client: options.client,
    viewers: options.viewers,
    worker: options.client,
    ...(options.versions === undefined ? {} : { versions: options.versions }),
    ...(options.previewGitDraft && !options.server ? { previewGitDraft: true } : {}),
    ...(options.browserMcp ? { mcp: true } : {}),
    ...(options.relayUrl ? { relayUrl: options.relayUrl } : {}),
    ...(options.collabUrl ? { collabUrl: options.collabUrl } : {}),
});

const INSTANCE_PATH = "/api/instance";

export const runApplication = async (
    options: ApplicationOptions,
    development = false,
    ready: typeof terminal.ready = terminal.ready,
) => {
    if (development && (options.project === undefined || !options.client || !options.server))
        throw new Error("Development requires a local project and its client");
    if (options.project === undefined && (!options.client || options.mcp))
        throw new Error(
            "Supply a workspace folder, manifest or --repo <git-url> to start a file service",
        );
    const localServer = options.server && options.project !== undefined;
    const address =
        options.workspaceUrl ?? (localServer ? validateServerUrl(options.origin) : undefined);
    let clientRoot: string | undefined;
    const localShell = () => {
        if (!clientRoot) return;
        // Published revisions resolve over the workspace connection. Never expose draft colors.
        const published = options.product === "reader" && !development;
        try {
            if (published && (options.versions !== "latest" || gitHeadFile(clientRoot))) return;
            const manifest = manifestSettings(clientRoot);
            if (!manifest || (published && manifest.version)) return;
            if (!manifest.accentColor && manifest.themes?.length !== 1) return;
            return clientShell(options.product === "reader", address, options.browserMcp, manifest);
        } catch {
            // The regular shell can still show an error and offer a retry during a file change.
            return;
        }
    };
    const client = options.client
        ? staticClientHandler(await clientAssets(address, clientOptions(options)), localShell)
        : undefined;
    let startStdio: (() => Promise<void>) | undefined;
    let done: Promise<void> | undefined;
    const stdioAbort = new AbortController();
    let plugins: Awaited<ReturnType<typeof attachWorkspaceServer>>["plugins"] | undefined;
    const tls = options.tls
        ? { cert: readFileSync(options.tls.cert), key: readFileSync(options.tls.key) }
        : undefined;
    const listeners: Server[] = [];
    const makeServer = (): Server => {
        const server = tls ? createSecureServer(tls) : createServer();
        server.requestTimeout = 30_000;
        listeners.push(server);
        return server;
    };
    const listen = async (server: Server, port: number) => {
        await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(port, "127.0.0.1", () => {
                server.off("error", reject);
                resolve();
            });
        });
        const address = server.address();
        if (!address || typeof address === "string") throw new Error("Missing listen address");
        return `${tls ? "https" : "http"}://localhost:${address.port}`;
    };
    const server = makeServer();
    if (client || localServer)
        server.on("request", (req, res) => {
            if (options.instance && req.url === INSTANCE_PATH)
                return void res
                    .writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" })
                    .end(options.instance);
            if (plugins && req.url?.startsWith("/api/plugins/")) return void plugins(req, res);
            if (client) return client(req, res);
            res.writeHead(404).end("Not found");
        });
    let mcpServer: Server | undefined;
    let mcpUrl: string | undefined;
    let dispose = () => {};
    let disposeVersions = () => {};
    let disposeWorkspace = () => {};
    let closing: Promise<void> | undefined;
    const close = () =>
        (closing ??= (async () => {
            stdioAbort.abort();
            await done?.catch(() => {});
            dispose();
            disposeVersions();
            await Promise.all(
                listeners.map(
                    (listener) =>
                        new Promise<void>((resolve) => {
                            listener.close(() => resolve());
                            listener.closeAllConnections();
                        }),
                ),
            );
            process.removeListener("exit", disposeWorkspace);
            disposeWorkspace();
        })());
    try {
        if (options.project !== undefined && (options.server || options.mcp)) {
            let project = options.project;
            if (options.repo !== undefined) {
                // Inherited Git selectors must never redirect a remote workspace into the caller's repository.
                for (const key of Object.keys(process.env))
                    if (
                        /^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|CEILING_DIRECTORIES|CONFIG|CONFIG_PARAMETERS|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+)$/.test(
                            key,
                        )
                    )
                        delete process.env[key];
                const { prepareGitWorkspace } = await import("./git-workspace.js");
                const workspace = await prepareGitWorkspace(
                    options.repo,
                    options.product === "editor" ? "edit" : "view",
                    { path: project },
                );
                project = workspace.manifest;
                disposeWorkspace = workspace.dispose;
                process.once("exit", disposeWorkspace);
                if (options.product === "editor")
                    terminal.info(
                        `${workspace.reused ? "Reusing" : "Saved"} workspace: ${workspace.root}`,
                    );
            } else if (/^file:/i.test(project)) {
                const url = new URL(project);
                if (url.username || url.password || url.search || url.hash)
                    throw new Error(
                        "Local file URLs must not contain credentials, query or fragment",
                    );
                project = fileURLToPath(url);
            } else if (
                !isAbsolute(project) &&
                !existsSync(resolve(project)) &&
                /^(?:[a-z][a-z\d+.-]*:|[^/\s]+@[^/\s]+:)/i.test(project)
            ) {
                throw new Error(
                    "Pass Git repository URLs with --repo <git-url> or a workspace server address with --workspace-url <url>",
                );
            }
            process.env.DOOC_REMOTE_WORKSPACE = options.repo === undefined ? "0" : "1";
            const input = existsSync(join(project, MANIFEST_FILE))
                ? join(project, MANIFEST_FILE)
                : project;
            // Editor MCP can start first and let the agent add the first document.
            const unconfigured =
                options.product === "editor" && !options.server && options.repo === undefined
                    ? unconfiguredRoot(input)
                    : undefined;
            const root = unconfigured ?? projectRoot(input);
            if (options.server) {
                clientRoot = root;
                const workspaceServer = await attachWorkspaceServer(
                    server,
                    join(root, manifestFile(root)),
                    options.origin,
                    options.pluginModule,
                    options.product === "reader",
                    options.shared,
                    options.versions,
                    development ? "development" : options.previewGitDraft ? "local" : "published",
                    options.viewers,
                    options.serverWebMcp,
                );
                dispose = workspaceServer;
                plugins = workspaceServer.plugins;
            }
            if (options.mcp) {
                const { gitOrigin } = await loadReaderPlugins(options.pluginModule);
                const catalog = createDocumentVersions(root);
                disposeVersions = catalog.close;
                const selection = parseVersionSelection(options.versions ?? "latest");
                const mcpRoot =
                    options.product === "reader" && !development
                        ? async () => {
                              const { rows } = await resolveVersionSelection(
                                  catalog,
                                  selection,
                                  options.versions ?? "latest",
                              );
                              const latest = rows[0];
                              if (latest) return catalog.open(latest.revision);
                              return root;
                          }
                        : root;
                const mcpOptions = {
                    readOnly: options.product === "reader",
                    gitOrigin,
                    ...(options.bundledSkills ? { bundledSkills: options.bundledSkills } : {}),
                };
                if (options.mcpTransport === "stdio")
                    startStdio = () => startMcp(mcpRoot, mcpOptions, stdioAbort.signal);
                else {
                    mcpServer = client || localServer ? makeServer() : server;
                    mcpServer.on("request", createMcpHandler(mcpRoot, mcpOptions));
                }
            }
        }
        if (!localServer) server.on("upgrade", (_req, socket) => socket.destroy());
        if (client || localServer || mcpServer) {
            const origin = await listen(server, options.port);
            const endpoints: Record<string, string> = {};
            if (client)
                endpoints[options.product === "editor" ? "Editor" : "Reader"] = `${origin}/`;
            else if (localServer) endpoints.Workspace = validateServerUrl(origin);
            if (mcpServer) {
                const mcpOrigin =
                    mcpServer === server ? origin : await listen(mcpServer, options.mcpPort ?? 0);
                mcpUrl = `${mcpOrigin}/mcp`;
                endpoints.MCP = mcpUrl;
            } else if (startStdio) endpoints.MCP = "stdio";
            ready(endpoints, development);
        }
        if (startStdio) {
            if (!client && !options.server) ready({ MCP: "stdio" });
            done = startStdio();
        }
        return { server, mcpUrl, close, done };
    } catch (error) {
        await close();
        throw error;
    }
};

export const buildApplication = async (options: ApplicationOptions): Promise<void> => {
    if (existsSync(options.out))
        throw new Error(`Application output already exists: ${options.out}`);
    const assets = await clientAssets(options.workspaceUrl, clientOptions(options));
    const bundle = options.split
        ? splitApplication(assets, options.product)
        : { data: applicationHtml(assets, options.product) };
    writeBuildOutput(options.out, bundle, { exclusive: true });
};

export const applicationCommand = async (
    product: "editor" | "reader",
    args: string[],
    entry: "cli" | "launcher" = "cli",
    defaults: LauncherDefaults = {},
    bundledSkills?: readonly ProjectSkill[],
): Promise<void> => {
    const options = parseApplicationOptions(product, args, entry, defaults);
    if (options && bundledSkills) options.bundledSkills = bundledSkills;
    if (!options) {
        console.log(
            commandHelp(
                entry === "launcher"
                    ? [product, "run"]
                    : args[0] === "build" || args[0] === "run"
                      ? [product, args[0]]
                      : [product],
                entry === "launcher",
            ),
        );
        return;
    }
    if (options.action === "build") {
        await buildApplication(options);
        console.log(options.out);
    } else {
        const name = options.client
            ? options.product === "editor"
                ? "Editor"
                : "Reader"
            : options.server
              ? "Workspace"
              : "MCP";
        terminal.starting(name);
        const running = await runApplication(options).catch((error) => {
            terminal.failed(name);
            throw error;
        });
        const stop = () => {
            void running.close();
        };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
        if (running.done) {
            try {
                await running.done;
            } finally {
                process.removeListener("SIGINT", stop);
                process.removeListener("SIGTERM", stop);
                await running.close();
            }
        }
    }
};

/** Parse the options for `dooc [folder|manifest]`, which starts both applications. */
export const parseBothApplicationOptions = (args: string[]): ApplicationOptions[] | undefined => {
    const { positionals, values } = parseApplicationArgs(args);
    checkOptionScope(values, sharedLaunchOptions, "dooc. Use dooc editor run or dooc reader run");
    if (values.help) return;
    const port = parsePort(values.port ?? "3000");
    if (port === 65535) throw new Error("Choose a port below 65535; the reader uses the next one");
    const local =
        !positionals.length && values.repo === undefined && values["workspace-url"] === undefined;
    return (["editor", "reader"] as const).flatMap(
        (product, index) =>
            parseApplicationOptions(product, [
                "--port",
                String(port + index),
                ...(local ? ["."] : positionals),
                ...Object.entries(values).flatMap(([name, value]) =>
                    name === "port" ? [] : [`--${name}`, String(value)],
                ),
            ]) ?? [],
    );
};

/** Create the manifest in an existing folder that has none, and return the workspace manifest. */
const prepareWorkspace = (source: string): { file: string; created: boolean } => {
    const path = /^file:/i.test(source) ? fileURLToPath(source) : source;
    const empty = unconfiguredRoot(path);
    let created = false;
    if (empty) {
        const file = join(empty, MANIFEST_FILE);
        try {
            writeFileSync(file, serializeManifest([], { format: "document" }), { flag: "wx" });
            created = true;
        } catch (error) {
            // Another run may have created it first.
            if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
                throw error;
        }
    }
    const input = existsSync(join(path, MANIFEST_FILE)) ? join(path, MANIFEST_FILE) : path;
    const root = projectRoot(input);
    return { file: join(root, manifestFile(root)), created };
};

const uncommitted = async (manifest: string): Promise<boolean> => {
    const root = dirname(manifest);
    if (!gitHeadFile(root) || usesHashVersion(manifestSettings(root)?.version)) return false;
    try {
        await git(root, ["cat-file", "-e", `HEAD:./${basename(manifest)}`]);
        return false;
    } catch {
        return true;
    }
};

const runningInstance = async (options: ApplicationOptions): Promise<boolean> => {
    try {
        const response = await fetch(new URL(INSTANCE_PATH, `http://localhost:${options.port}`), {
            redirect: "error",
            signal: AbortSignal.timeout(1000),
        });
        return response.ok && (await response.text()) === options.instance;
    } catch {
        return false;
    }
};

export const bothApplicationsCommand = async (args: string[]): Promise<void> => {
    const applications = parseBothApplicationOptions(args);
    if (!applications) {
        console.log(commandHelp());
        return;
    }
    const [first] = applications;
    const manifest =
        first?.project !== undefined && first.repo === undefined
            ? prepareWorkspace(first.project)
            : undefined;
    for (const options of applications) {
        if (manifest) options.project = manifest.file;
        options.instance = createHash("sha256")
            .update(
                JSON.stringify([
                    packageVersion,
                    {
                        ...options,
                        project: manifest ? realpathSync(manifest.file) : options.project,
                    },
                ]),
            )
            .digest("hex");
    }
    if (manifest) terminal.manifest(manifest.file, manifest.created);
    // TLS launches use certificates that this check may not trust, so they report the busy port.
    if (!first?.tls && (await Promise.all(applications.map(runningInstance))).every(Boolean)) {
        const [Editor = "", Reader = ""] = applications.map(
            ({ port }) => `http://localhost:${port}/`,
        );
        const running = { text: "already running" };
        terminal.ready({ Editor, Reader }, false, { Editor: running, Reader: running });
        return;
    }
    const endpoints: Record<string, string> = {};
    const running: Awaited<ReturnType<typeof runApplication>>[] = [];
    const close = async () => {
        await Promise.all(running.map((application) => application.close()));
    };
    let name = "";
    try {
        for (const options of applications) {
            name = options.product === "editor" ? "Editor" : "Reader";
            terminal.starting(name);
            running.push(
                await runApplication(options, false, (addresses) => {
                    Object.assign(endpoints, addresses);
                }),
            );
        }
    } catch (error) {
        await close();
        terminal.failed(name);
        if (error instanceof Error && "code" in error && error.code === "EADDRINUSE")
            throw new Error(
                `Port ${"port" in error ? error.port : first?.port} is already in use. Stop that program or choose another port with --port.`,
            );
        throw error;
    }
    const notes: Parameters<typeof terminal.ready>[2] =
        manifest && applications[1]?.previewGitDraft && (await uncommitted(manifest.file))
            ? { Reader: { text: "read-only draft until the first document commit" } }
            : {};
    terminal.ready(endpoints, false, notes);
    const stop = () => {
        void close();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
};
