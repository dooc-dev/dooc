import git from "isomorphic-git";
import { projectRoot, readManifest, sectionManifest } from "../../engine/src/compiler/manifest.js";
import { configureEngine } from "../../engine/src/core/compute.js";
import {
    flattenTree,
    isManifestFile,
    MANIFEST_FILE,
} from "../../engine/src/core/content-metadata.js";
import {
    type DocumentRevision,
    latestVersionOnly,
    parseVersionSelection,
    selectVersions,
} from "../../engine/src/core/document-version.js";
import { docPath } from "../../engine/src/core/routing.js";
import { wasmBinding } from "../../engine/src/core/wasm.js";
import type { WorkspaceSource } from "../../engine/src/core/workspace.js";
import {
    type BrowserGitOptions,
    createBrowserGit,
    gitOptions,
} from "../../workspace/src/browser-git.js";
import { branchObjects } from "../../workspace/src/browser-git-conflicts.js";
import { basename, dirname, fs, join } from "../../workspace/src/browser-host.js";
import { prepareBrowserSources } from "../../workspace/src/browser-manifests.js";
import { messagePort } from "../../workspace/src/browser-port.js";
import {
    changedFiles,
    type FileSnapshot,
    memoryFiles,
    persistFiles,
    readDirectory,
    replaceMemory,
    type WorkspaceDirectory,
} from "../../workspace/src/browser-storage.js";
import { createBrowserVersions } from "../../workspace/src/browser-versions.js";
import {
    runCodeTool,
    validateCodeTools,
    validateTextfileCode,
} from "../../workspace/src/editor-tools.js";
import { fileOperation } from "../../workspace/src/file-operation.js";
import type { GitState } from "../../workspace/src/git-types.js";
import { callBrowserMcpTool } from "../../workspace/src/mcp-tools.js";
import { assertReadOnlyOperation } from "../../workspace/src/read-only.js";
import { createWorkspaceServer } from "../../workspace/src/server.js";
import { applicationRequest } from "./application-request.js";
import { createDocumentApplication } from "./document-application.js";
import { gitDiffHtml } from "./document-diff-report.js";
import { defaultFontFile, readerFontFace } from "./font-settings.js";
import { createMcpOperations } from "./mcp-operations.js";

declare const DOOC_WORKER_ENGINE: null | {
    bytes: string;
    digest: string;
    profile: string;
    toolchain: string;
};

// This instance belongs to the workspace worker and dies with it. Compile on
// first use so opening the picker and remote-only clients incur no Wasm work.
if (typeof DOOC_WORKER_ENGINE !== "undefined" && DOOC_WORKER_ENGINE) {
    const { bytes, ...artifact } = DOOC_WORKER_ENGINE;
    configureEngine("auto", () => ({
        target: "wasm",
        ...artifact,
        ...wasmBinding(
            new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(bytes, "base64"))),
        ),
    }));
}

const repository = "/workspace";
declare const DOOC_READ_ONLY: boolean;
declare const DOOC_MCP: boolean;
declare const DOOC_MINIMUM_VIEWERS: boolean;
const readOnly = typeof DOOC_READ_ONLY !== "undefined" && DOOC_READ_ONLY;
const mcpEnabled = typeof DOOC_MCP !== "undefined" && DOOC_MCP;
let directory: WorkspaceDirectory;
let root: string;
let app: ReturnType<typeof createDocumentApplication>;
let driver: ReturnType<typeof createBrowserGit> | undefined;
let source: WorkspaceSource;
const base = new Map<string, string | null>();
let options: BrowserGitOptions = {};
let queue: Promise<unknown> = Promise.resolve();
let manifest = "dooc.yaml";
let pendingDocuments: { paths: string[]; before: FileSnapshot } | undefined;
let label = "Documents";
let baseHead: string | undefined;
let catalog: ReturnType<typeof createBrowserVersions>;
let selection = parseVersionSelection(readOnly ? "latest" : "*");
let selectionText = readOnly ? "latest" : "*";
const historicalApps = new Map<string, ReturnType<typeof createDocumentApplication>>();
const sectionCatalogs = new Map<string, ReturnType<typeof createBrowserVersions>>();

const makeApp = (path: string) => {
    const gitBaseText = async (_root: string, file: string) => {
        if (!driver || !baseHead || (path !== repository && !path.startsWith(`${repository}/`)))
            return null;
        const prefix = path.slice(repository.length + 1);
        const key = prefix ? `${prefix}/${file}` : file;
        if (!base.has(key)) base.set(key, await driver.base(key, baseHead));
        return base.get(key) ?? null;
    };
    const documentApp = createDocumentApplication(path, {
        prepareSources: (root) => prepareBrowserSources(root, options.corsProxy),
        scalarJs: async () => {
            const response = await fetch(
                globalThis.__doocClientAssets?.["/assets/scalar.js"] ??
                    new URL("scalar.js", self.location.href),
            );
            if (!response.ok) throw new Error("Could not load the OpenAPI viewer.");
            return response.text();
        },
        fontCss: () => readerFontFace(`/assets/fonts/${defaultFontFile}`),
        downloadFontCss: async () => {
            const [font, license] = await Promise.all(
                [defaultFontFile, "LICENSE.txt"].map((name) =>
                    fetch(
                        globalThis.__doocClientAssets?.[`/assets/fonts/${name}`] ??
                            new URL(`fonts/${name}`, self.location.href),
                    ),
                ),
            );
            if (!font?.ok || !license?.ok) throw new Error("Could not load the reader font.");
            const data = Buffer.from(await font.arrayBuffer()).toString("base64");
            return readerFontFace(`data:font/woff2;base64,${data}`, await license.text());
        },
        readWorkspaceSource: () => source,
        sourceFileBase: () => undefined,
        gitBaseText,
        changedTrackedFiles: async (root) =>
            driver ? driver.changedTrackedFiles(root.slice(repository.length + 1)) : new Set(),
        runCodeTool,
        validateCodeTools,
        validateTextfileCode,
    });
    if (typeof DOOC_MINIMUM_VIEWERS !== "undefined" && DOOC_MINIMUM_VIEWERS)
        documentApp.configure({ previews: { domains: [], viewers: "minimum" } });
    return documentApp;
};
const versionRows = async (selected = catalog) => {
    const all = await selected.list();
    const rows = selectVersions(all, selection);
    if (readOnly && !all.length && selected.enabled())
        throw new Error(
            "No published document versions. Commit Git sources or build a source snapshot first.",
        );
    if (readOnly && !rows.length && (all.length || selectionText !== "latest"))
        throw new Error("No document versions match the publication selection");
    return rows;
};
const versionContext = (input: Record<string, unknown>) => {
    const section = typeof input.section === "string" ? input.section : undefined;
    const selected =
        typeof input.manifest === "string"
            ? section
                ? join(dirname(section), input.manifest)
                : input.manifest
            : section;
    if (!selected) return { catalog, manifest: undefined, basePath: "" };
    const file = sectionManifest(root, selected);
    let next = sectionCatalogs.get(file);
    if (!next) {
        let repository = dirname(file);
        while (!fs.existsSync(`${repository}/.git`) && dirname(repository) !== repository)
            repository = dirname(repository);
        next = createBrowserVersions(repository, dirname(file), basename(file), (root) =>
            prepareBrowserSources(root, options.corsProxy),
        );
        sectionCatalogs.set(file, next);
    }
    const pages = flattenTree(readManifest(root).tree);
    const mount = pages.find((page) => page.origin === selected);
    return {
        catalog: next,
        manifest: selected,
        basePath: !section && mount ? docPath(pages, mount.id) : "",
    };
};

const manifestAt = async (ref: string): Promise<boolean> => {
    try {
        const oid = await git.resolveRef({ fs, dir: repository, ref });
        await git.readBlob({ fs, dir: repository, oid, filepath: manifest });
        return true;
    } catch {
        return false;
    }
};

const configure = async () => {
    const state = await driver?.identity();
    source = state
        ? { protocol: "git", repo: label, branch: state.branch || "Detached HEAD" }
        : { protocol: "storage", folder: label, service: "Browser" };
    if (driver && state?.head !== baseHead) {
        baseHead = state?.head;
        base.clear();
    }
    app.configure({ workspace: source, downloads: !readOnly });
};

function documentPaths(): string[] {
    const paths: string[] = [];
    const visit = (prefix: string) => {
        for (const name of fs.readdirSync(join(repository, prefix)) as string[]) {
            if (name === ".git" || name === ".dooc" || name === "node_modules") continue;
            const path = join(prefix, name);
            const stat = fs.lstatSync(join(repository, path));
            if (stat.isDirectory()) visit(path);
            else if (stat.isFile() && isManifestFile(name)) paths.push(path);
        }
    };
    visit("");
    return paths.sort((a, b) =>
        a === MANIFEST_FILE ? -1 : b === MANIFEST_FILE ? 1 : a.localeCompare(b),
    );
}

const openDocument = async (path: string, before: FileSnapshot) => {
    manifest = path;
    root = projectRoot(join(repository, manifest));
    driver = fs.existsSync(`${repository}/.git`)
        ? createBrowserGit(
              repository,
              options,
              label,
              (head, input) =>
                  gitDiffHtml(root, head, createBrowserVersions(repository, root), input),
              directory.kind,
          )
        : undefined;
    app = makeApp(root);
    catalog = createBrowserVersions(repository, root, basename(manifest), (root) =>
        prepareBrowserSources(root, options.corsProxy),
    );
    await configure();
    server.broadcast("phase", "storage");
    if (!readOnly) await persistFiles(directory, before, memoryFiles(repository));
    return {
        label: source.protocol === "git" ? `${directory.name} / ${source.branch}` : directory.name,
        manifest,
        source,
    };
};

const initialize = async (input: Record<string, unknown>) => {
    if (pendingDocuments) {
        const path = input.manifest;
        if (typeof path !== "string" || !pendingDocuments.paths.includes(path))
            throw new Error("Choose a document from this workspace");
        const { before } = pendingDocuments;
        pendingDocuments = undefined;
        return openDocument(path, before);
    }
    if (directory) throw new Error("Workspace is already open");
    if (readOnly && (input.create || input.clone || input.files))
        throw new Error("This workspace is read-only");
    directory = input.directory as WorkspaceDirectory;
    if (
        !directory ||
        (directory.kind !== "directory" && directory.kind !== "indexeddb") ||
        typeof directory.name !== "string"
    )
        throw new Error("Choose a storage directory");
    options = (input.git ?? {}) as BrowserGitOptions;
    selectionText =
        readOnly && typeof input.versions === "string" ? input.versions : readOnly ? "latest" : "*";
    selection = parseVersionSelection(selectionText);
    label = typeof input.label === "string" ? input.label : directory.name;
    manifest = typeof input.manifest === "string" ? input.manifest : "dooc.yaml";
    if (
        manifest
            .split("/")
            .some((part) => !part || part === "." || part === ".." || /[\\\0]/.test(part))
    )
        throw new Error("Invalid manifest path");
    const before = await readDirectory(directory);
    replaceMemory(repository, before);
    try {
        if (input.files instanceof Map) {
            if (before.size) throw new Error("Branch storage must be empty");
            replaceMemory(repository, input.files as FileSnapshot);
            if (typeof input.branch !== "string") throw new Error("Choose a branch");
            if (!(await manifestAt(input.create ? "HEAD" : `refs/heads/${input.branch}`)))
                throw new Error(
                    input.create
                        ? `Commit ${manifest} before creating a branch; new workspaces start from HEAD.`
                        : `Branch ${input.branch} does not contain ${manifest}.`,
                );
            if (input.create) await git.branch({ fs, dir: repository, ref: input.branch });
            await git.checkout({ fs, dir: repository, ref: input.branch, force: true });
        } else if (input.clone) {
            if (before.size) throw new Error("Clone storage must be empty");
            if (!options.url) throw new Error("Enter a Git HTTPS URL");
            await git.clone({
                ...gitOptions(repository, options),
                url: options.url,
                singleBranch: false,
            });
        } else if (input.create) {
            if (before.size) throw new Error("New workspace storage must be empty");
            fs.mkdirSync(`${repository}/content`, { recursive: true });
            fs.writeFileSync(
                `${repository}/dooc.yaml`,
                "document:\n  title: Welcome\n  url: content/welcome.md\n",
            );
            fs.writeFileSync(
                `${repository}/content/welcome.md`,
                "# Welcome\n\nWrite your first document here.\n",
            );
            await git.init({ fs, dir: repository, defaultBranch: "main" });
            if (options.url)
                await git.addRemote({ fs, dir: repository, remote: "origin", url: options.url });
        }
        if (fs.existsSync(`${repository}/.git`) && !fs.statSync(`${repository}/.git`).isDirectory())
            throw new Error(
                "Linked Git worktrees require the workspace server. Open a repository with its own .git directory.",
            );
        if (input.prepare) {
            const paths = input.create ? [manifest] : documentPaths();
            if (!paths.length)
                throw new Error(
                    "No document found. Choose a folder or repository containing dooc.yaml or <name>.dooc.yaml.",
                );
            pendingDocuments = { paths, before };
            return { manifests: paths };
        }
        return await openDocument(manifest, before);
    } catch (error) {
        replaceMemory(repository, before);
        throw error;
    }
};

const operations = {
    initialize,
    versions: async (input: Record<string, unknown>) => {
        const context = versionContext(input);
        if (input.action === "list" && input.display === true && !readOnly && !input.revision) {
            const display = await context.catalog.workingVersion();
            if (display) return { ...display, basePath: context.basePath };
        }
        const rows = await versionRows(context.catalog);
        const selectedVersion =
            typeof input.revision === "string"
                ? await context.catalog.versionAt(input.revision)
                : undefined;
        if (input.action === "list")
            return {
                versions: rows,
                basePath: context.basePath,
                current: rows.find((row) => row.current)?.version,
                selected:
                    selectedVersion ??
                    (readOnly ? rows[0]?.version : rows.find((row) => row.current)?.version),
                selector: selectionText,
                showSelector: rows.length > 1 && !(readOnly && latestVersionOnly(selection)),
            };
        if (input.action !== "open") throw new Error("Invalid version action");
        const row =
            input.version === "latest"
                ? rows[0]
                : rows.find((row) => row.version === input.version);
        if (!row) throw new Error("Document version is not published");
        return { ...row, manifest: context.manifest };
    },
    ...(mcpEnabled
        ? {
              mcp: (input: Record<string, unknown>) =>
                  callBrowserMcpTool(
                      createMcpOperations(root),
                      input,
                      readOnly || typeof input.revision === "string",
                  ),
          }
        : {}),
    http: (input: Record<string, unknown>) =>
        applicationRequest(app, readOnly ? "preview" : "edit", input),
    files: (input: Record<string, unknown>) => fileOperation(root, input),
    git: async (input: Record<string, unknown>) => {
        if (!driver) throw new Error("This directory is not a Git repository");
        const result = await driver.prepare(input);
        // The next draft preview can run without another storage read.
        if (["commit", "autoCommit", "pull"].includes(String(input.action))) await configure();
        if (input.action === "branches") {
            const state = result as GitState;
            const unavailable: string[] = [];
            for (const branch of state.branches)
                if (
                    !(branch === state.branch
                        ? fs.existsSync(`${repository}/${manifest}`) &&
                          fs.statSync(`${repository}/${manifest}`).isFile()
                        : await manifestAt(`refs/heads/${branch}`))
                )
                    unavailable.push(branch);
            state.branchWorkspaces = {
                manifest,
                unavailable,
                canCreate: await manifestAt("HEAD"),
            };
        }
        return result;
    },
    workspaces: async (input: Record<string, unknown>) => {
        if (input.action === "mergeSource" && driver) {
            const { branch, head } = await driver.identity();
            return { branch, head, objects: branchObjects(repository) };
        }
        if (input.action !== "branch" || !driver)
            throw new Error("Open a Git repository to switch branches");
        const state = await driver.identity();
        if (!state.head) throw new Error("Create the first commit before opening another branch");
        // A branch opens from committed files; drafts and working changes stay in their original pane.
        return {
            files: new Map(
                [...memoryFiles(repository)].filter(([file]) => file.startsWith(".git/")),
            ),
            manifest,
        };
    },
};

const server = createWorkspaceServer(
    Object.fromEntries(
        Object.entries(operations).map(([name, op]) => [
            name,
            (input: Record<string, unknown>, _session: unknown, signal?: AbortSignal) => {
                const checkDeadline = () => {
                    signal?.throwIfAborted();
                    if (
                        name === "mcp" &&
                        input.deadline !== undefined &&
                        (typeof input.deadline !== "number" ||
                            !Number.isFinite(input.deadline) ||
                            Date.now() >= input.deadline)
                    )
                        throw new Error("MCP request expired before execution");
                };
                const run = async (): Promise<unknown> => {
                    signal?.throwIfAborted();
                    if (name === "initialize") return initialize(input);
                    if (!app) throw new Error("Open a workspace first");
                    checkDeadline();
                    if (readOnly && name !== "mcp") assertReadOnlyOperation(name, input);
                    const execute = async () => {
                        if (name === "versions" || (!readOnly && input.revision === undefined))
                            return op(input);
                        const context = versionContext(input);
                        const rows = await versionRows(context.catalog);
                        const row: DocumentRevision | undefined =
                            input.revision === undefined
                                ? rows[0]
                                : rows.find((row) => row.revision === input.revision);
                        if (!row && input.revision !== undefined)
                            throw new Error("Document version is not published");
                        if (!row) return op(input);
                        if (name !== "mcp") assertReadOnlyOperation(name, input, !readOnly);
                        const previousRoot = root;
                        const previousApp = app;
                        root = await context.catalog.open(row.revision);
                        let historical = historicalApps.get(root);
                        if (!historical) {
                            historical = makeApp(root);
                            historical.configure({ readOnly: true, workspace: source });
                            historicalApps.set(root, historical);
                        }
                        app = historical;
                        try {
                            return await op(input);
                        } finally {
                            root = previousRoot;
                            app = previousApp;
                        }
                    };
                    // Startup navigation shares the snapshot just opened by initialize.
                    if (
                        name === "http" &&
                        input.method === "GET" &&
                        typeof input.url === "string"
                    ) {
                        const url = new URL(input.url, "http://workspace");
                        if (url.pathname === "/api/nav" && url.searchParams.has("startup")) {
                            // Published versions may depend on included remote manifests.
                            if (readOnly || input.revision !== undefined)
                                await prepareBrowserSources(root, options.corsProxy);
                            return execute();
                        }
                    }
                    // Draft previews use the current snapshot; saves and navigation resync storage.
                    if (
                        name === "http" &&
                        input.method === "POST" &&
                        typeof input.url === "string" &&
                        ["/api/render", "/api/lint"].includes(input.url.split("?")[0] ?? "")
                    )
                        return execute();
                    const known = memoryFiles(repository);
                    const before = await readDirectory(directory);
                    replaceMemory(repository, before);
                    await configure();
                    await prepareBrowserSources(root, options.corsProxy);
                    checkDeadline();
                    if (readOnly || input.revision !== undefined) return execute();
                    try {
                        const value = await execute();
                        if (
                            value &&
                            typeof value === "object" &&
                            ((name === "http" &&
                                "status" in value &&
                                Number(value.status) >= 400) ||
                                (name === "mcp" && "error" in value))
                        ) {
                            replaceMemory(repository, before);
                            return value;
                        }
                        const after = memoryFiles(repository);
                        server.broadcast("phase", "storage");
                        await persistFiles(directory, before, after);
                        const prefix =
                            root === repository ? "" : `${root.slice(repository.length + 1)}/`;
                        const changed = changedFiles(known, after)
                            .filter((file) => !file.startsWith(".git/") && file.startsWith(prefix))
                            .map((file) => file.slice(prefix.length));
                        // Match the native watcher's metadata events. An empty list would
                        // invalidate every preview even when only the index changed.
                        if (name === "git" && !changed.length) {
                            const action = String(input.action);
                            if (action === "stage" || action === "unstage")
                                changed.push(".git/index");
                            else if (
                                [
                                    "commit",
                                    "autoCommit",
                                    "fetch",
                                    "push",
                                    "pull",
                                    "trackBranch",
                                    "deleteBranch",
                                ].includes(action)
                            )
                                changed.push(".git/HEAD");
                        }
                        if (
                            changed.length > 0 ||
                            (name === "git" &&
                                ![
                                    "read",
                                    "branches",
                                    "diff",
                                    "diffReport",
                                    "checkConflicts",
                                    "mergeHistory",
                                    "prFiles",
                                ].includes(String(input.action))) ||
                            (name === "files" &&
                                !["read", "complete", "hashes", "icon-preview"].includes(
                                    String(input.action),
                                )) ||
                            (name === "http" &&
                                input.method === "POST" &&
                                !["/api/render", "/api/lint", "/api/download/selection"].includes(
                                    String(input.url),
                                ))
                        )
                            server.broadcast("change", { kind: "content", files: changed });
                        return value;
                    } catch (error) {
                        replaceMemory(repository, before);
                        throw error;
                    }
                };
                const locked = () =>
                    navigator.locks
                        ? navigator.locks.request(
                              `dooc-storage:${directory?.name ?? String(input.label)}`,
                              { signal },
                              run,
                          )
                        : run();
                const pending = queue.then(locked, locked);
                queue = pending.catch(() => {});
                // Run the provider lookup only after the local snapshot has been persisted.
                if (name !== "git") return pending;
                return pending.then((result) => {
                    if (typeof result !== "function") return result;
                    signal?.throwIfAborted();
                    return result();
                });
            },
        ]),
    ),
);
server.connect(messagePort(self as unknown as Worker), {});
