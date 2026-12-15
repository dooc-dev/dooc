import type { DocumentRevision } from "../../engine/src/core/document-version.js";
import { workspaceHttp } from "../../workspace/src/application-transport.js";
import type { BrowserGitOptions } from "../../workspace/src/browser-git.js";
import { messagePort } from "../../workspace/src/browser-port.js";
import type { WorkspaceDirectory } from "../../workspace/src/browser-storage.js";
import { createWorkspaceClient, type WorkspaceClient } from "../../workspace/src/client.js";
import {
    applicationHref,
    clientPath,
    workspaceLink,
    workspacePage,
    workspacePath,
} from "../../workspace/src/client-path.js";
import {
    openBranchWorkspace,
    registerWorkspace,
    selectWorkspace,
    type WorkspaceConnection,
    workspaceConnection,
    workspaceConnections,
} from "../../workspace/src/connection.js";
import { type DesktopConnection, desktopConnection } from "../../workspace/src/mcp-relay.js";
import { connectServer } from "../../workspace/src/socket-connection.js";
import { mountClientHtml, mountClientLinks } from "./client-mount.js";
import { mountEditorButtons } from "./editor-buttons-element.js";
import { mountEditorSettings } from "./editor-layout.js";
import { mountFontPickers } from "./font-picker.js";
import { createFontSettings } from "./font-settings.js";
import { updateReaderPage } from "./hmr-client.js";
import { mountUiLanguage } from "./i18n.js";
import { focusNavTree } from "./nav-focus.js";
import { readNavigationText, startNavLoading } from "./nav-loading.js";
import { updateNav } from "./nav-update.js";
import { mountPanelResize } from "./resize.js";
import { initializeThemes } from "./theme-picker.js";
import { showWorkspaceChooser, type WorkspaceOpening } from "./workspace-chooser.js";

const script = document.currentScript as HTMLScriptElement | null;
if (script?.src && !globalThis.__doocClientAssets)
    globalThis.__doocClientBase = new URL("../", script.src).pathname.replace(/\/$/, "");

type SavedWorkspace = {
    id: string;
    name: string;
    manifest: string;
    branch?: string;
    family: string;
};
const savedKey = "dooc.browser.workspaces";
const saved = (): SavedWorkspace[] => {
    try {
        return JSON.parse(localStorage.getItem(savedKey) || "[]");
    } catch {
        return [];
    }
};
const remember = (item: SavedWorkspace) =>
    localStorage.setItem(
        savedKey,
        JSON.stringify([...saved().filter((row) => row.id !== item.id), item]),
    );
const storageProjects = async (): Promise<FileSystemDirectoryHandle> => {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle("dooc", { create: !settings.readOnly });
};
const storageDirectory = async (id: string): Promise<WorkspaceDirectory> => {
    if (location.protocol === "file:") return { kind: "indexeddb", name: id };
    const projects = await storageProjects();
    return projects.getDirectoryHandle(id, { create: !settings.readOnly });
};
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

type ClientSettings = {
    server?: string;
    readOnly?: boolean;
    versions?: string;
    worker?: boolean;
    relayUrl?: string;
    collabUrl?: string;
    mcp?: boolean;
};
declare global {
    var __doocClientSettings: ClientSettings | undefined;
    var __doocDesktopConnection: DesktopConnection | undefined;
}
try {
    const connection = desktopConnection(location.hash);
    if (connection) {
        globalThis.__doocDesktopConnection = connection;
        history.replaceState(null, "", `${location.pathname}${location.search}`);
    }
} catch {
    console.error("Invalid Desktop MCP connection link");
}
let settings = globalThis.__doocClientSettings ?? {};
const emptyEditor = document.body?.dataset.emptyEditor !== undefined;
let rendered = !!document.getElementById("boot") || document.body?.dataset.doocReader === "true";

async function openBrowser(
    item: SavedWorkspace,
    directory: WorkspaceDirectory,
    git: BrowserGitOptions,
    initial: Record<string, unknown> = {},
    opening?: WorkspaceOpening,
): Promise<WorkspaceConnection> {
    const signal = opening?.signal;
    signal?.throwIfAborted();
    const existing = workspaceConnections().find((connection) => connection.id === item.id);
    if (existing) return existing;
    const worker = new Worker(clientPath("/assets/workspace-worker.js"));
    const port = messagePort(worker);
    const webMcp = settings.mcp || settings.relayUrl ? new AbortController() : undefined;
    let disconnected = () => {};
    port.closed = (handler) => {
        disconnected = handler;
    };
    const disconnect = () => {
        webMcp?.abort();
        disconnected();
    };
    worker.addEventListener("error", disconnect);
    const raw = createWorkspaceClient(port);
    let pending: Promise<unknown> = Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | undefined;
    raw.on("phase", (phase) => {
        if (phase === "storage") clearTimeout(timer);
    });
    const client: WorkspaceClient = {
        request: <T>(op: string, args?: Record<string, unknown>, signal?: AbortSignal) => {
            const run = async (): Promise<T> => {
                signal?.throwIfAborted();
                timer = setTimeout(
                    () => {
                        worker.terminate();
                        disconnect();
                    },
                    op === "initialize" || op === "git" ? 180_000 : 60_000,
                );
                try {
                    return await raw.request<T>(op, args, signal);
                } finally {
                    clearTimeout(timer);
                }
            };
            const next = pending.then(run, run);
            pending = next.catch(() => {});
            if (!signal) return next;
            return new Promise<T>((resolve, reject) => {
                const abort = () => reject(signal.reason);
                if (signal.aborted) abort();
                else signal.addEventListener("abort", abort, { once: true });
                void next
                    .then(resolve, reject)
                    .finally(() => signal.removeEventListener("abort", abort));
            });
        },
        on: raw.on,
        opened: raw.opened,
    };
    try {
        type Initialized = { source: { protocol: string; branch?: string }; manifest: string };
        const prepared = await client.request<Initialized | { manifests: string[] }>(
            "initialize",
            {
                directory,
                manifest: item.manifest,
                label: item.name,
                git,
                versions: settings.versions,
                ...initial,
            },
            signal,
        );
        let result: Initialized;
        if ("manifests" in prepared) {
            if (!opening) throw new Error("Choose a document from this workspace");
            const manifest =
                prepared.manifests.length === 1
                    ? prepared.manifests[0]
                    : await opening.chooseManifest(prepared.manifests);
            opening.beginCommit();
            result = await client.request<Initialized>("initialize", { manifest }, signal);
        } else result = prepared;
        signal?.throwIfAborted();
        item.manifest = result.manifest;
        item.branch = result.source.branch;
        const connection: WorkspaceConnection = {
            id: item.id,
            label: item.branch || item.name,
            family: item.family,
            branch: item.branch,
            readOnly: settings.readOnly,
            webMcpLifetime: webMcp?.signal,
            get branches() {
                return saved().flatMap((row) =>
                    row.family === item.family && row.branch ? [row.branch] : [],
                );
            },
            client,
            fetch: workspaceHttp(client),
            close: () => {
                document.dispatchEvent(
                    new CustomEvent("dooc:workspace-closed", { detail: item.id }),
                );
                worker.terminate();
                disconnect();
            },
            openBranch:
                result.source.protocol === "git" && !settings.readOnly
                    ? (branch, create = false) =>
                          openBranchWorkspace(item.family, branch, create, async () => {
                              const previous = saved().find(
                                  (row) => row.family === item.family && row.branch === branch,
                              );
                              if (previous && create)
                                  throw new Error("Branch already has a workspace");
                              if (previous)
                                  return openBrowser(
                                      previous,
                                      await storageDirectory(previous.id),
                                      git,
                                  );
                              const data = await client.request<{
                                  files: Map<string, Uint8Array>;
                                  manifest: string;
                              }>("workspaces", { action: "branch" });
                              const next: SavedWorkspace = {
                                  id: crypto.randomUUID(),
                                  name: item.name,
                                  manifest: data.manifest,
                                  branch,
                                  family: item.family,
                              };
                              const result = await openBrowser(
                                  next,
                                  await storageDirectory(next.id),
                                  git,
                                  { ...data, branch, create },
                              );
                              remember(next);
                              return result;
                          })
                    : undefined,
        };
        const openVersion = async (
            version: string,
            manifest?: string,
            section?: string,
        ): Promise<WorkspaceConnection> => {
            const revision = await client.request<DocumentRevision & { manifest?: string }>(
                "versions",
                {
                    action: "open",
                    version,
                    manifest,
                    section,
                },
            );
            if (revision.current && !settings.readOnly) return connection;
            const id = `${item.id}${revision.manifest ? `#${revision.manifest}` : ""}@${revision.revision}`;
            const existing = workspaceConnection(id);
            if (existing) return existing;
            const scoped: WorkspaceClient = {
                request: (op, args, signal) =>
                    client.request(
                        op,
                        {
                            ...args,
                            revision: revision.revision,
                            section: revision.manifest,
                        },
                        signal,
                    ),
                on: client.on,
                opened: client.opened,
            };
            const historical: WorkspaceConnection = {
                id,
                family: item.family,
                label: revision.version,
                readOnly: true,
                webMcpLifetime: webMcp?.signal,
                revision,
                manifest: revision.manifest,
                client: scoped,
                fetch: workspaceHttp(scoped),
                openVersion: (version, manifest) =>
                    openVersion(version, manifest, revision.manifest),
            };
            registerWorkspace(historical);
            return historical;
        };
        connection.openVersion = openVersion;
        registerWorkspace(connection);
        document.dispatchEvent(new CustomEvent("dooc:workspace-connected"));
        return connection;
    } catch (error) {
        worker.terminate();
        disconnect();
        throw error;
    }
}

const chooserStyle = `.workspace-dialog{color:var(--c-fg,#272727);background:var(--c-bg1,#fafaf8);border:1px solid var(--c-line,#d5d5d0);border-radius:8px;width:min(600px,calc(100vw - 32px));padding:24px;font:14px/1.5 system-ui;max-height:85vh;overflow:auto}.workspace-dialog::backdrop{background:#0005}.workspace-dialog h1{font-size:20px;margin:0 0 8px}.workspace-dialog p{margin:0 0 18px}.workspace-dialog form{display:grid;gap:14px}.workspace-dialog label{display:grid;gap:5px}.workspace-dialog input,.workspace-dialog select,.workspace-dialog button{font:inherit;color:inherit;background:var(--c-bg1,#fff);border:1px solid var(--c-line,#bcbcb6);border-radius:4px;padding:8px;min-width:0}.workspace-dialog select:focus-visible{outline:none;background:var(--c-raised,#eee)}.workspace-dialog details>div{display:grid;gap:12px;padding:14px 0}.workspace-dialog summary{cursor:pointer}.workspace-dialog .workspace-actions{display:flex;gap:8px;justify-content:flex-end}.workspace-dialog button[type=submit]{background:var(--c-fg,#222);color:var(--c-bg1,#fff)}.workspace-dialog [role=status]{white-space:pre-wrap;margin:0}.workspace-dialog [role=status][data-error]{color:var(--c-danger,#b42318)}.workspace-dialog [hidden]{display:none!important}`;

function chooseWorkspace(pane?: string): void {
    if (document.querySelector(".workspace-dialog")) return;
    if (!emptyEditor) document.getElementById("client-loading")?.setAttribute("hidden", "");
    document.getElementById("client-start")?.removeAttribute("hidden");
    const projects = saved();
    showWorkspaceChooser(
        {
            local: settings.worker !== false,
            readOnly: !!settings.readOnly,
            saved: projects,
            open: async (choice, opening) => {
                let connection: WorkspaceConnection;
                const previous =
                    choice.method === "saved"
                        ? projects.find((row) => row.id === choice.id)
                        : undefined;
                if (choice.method === "saved" && !previous)
                    throw new Error("Choose a saved project");
                const picked = "directory" in choice ? choice.directory : undefined;
                const id = previous?.id ?? crypto.randomUUID();
                const item: SavedWorkspace = previous ?? {
                    id,
                    family: id,
                    name: picked?.name ?? ("name" in choice ? choice.name : "Documents"),
                    manifest: "dooc.yaml",
                };
                const directory = picked ?? (await storageDirectory(id));
                try {
                    connection = await openBrowser(
                        item,
                        directory,
                        choice.git,
                        {
                            create: choice.method === "new",
                            clone: choice.method === "clone",
                            prepare: choice.method !== "saved",
                        },
                        opening,
                    );
                } catch (error) {
                    if (!previous && !picked && directory.kind === "directory")
                        await (await storageProjects()).removeEntry(id, { recursive: true });
                    throw error;
                }
                if (!picked) remember(item);
                opening.beginCommit();
                if (rendered) {
                    document.dispatchEvent(
                        new CustomEvent("dooc:select-workspace", {
                            detail: { id: connection.id, pane },
                        }),
                    );
                } else void render(connection).catch(showStartupError);
            },
        },
        chooserStyle,
    );
}

function attach(): void {
    mountEditorButtons();
    mountClientLinks();
    if (emptyEditor) {
        mountUiLanguage();
        mountEditorSettings(document.getElementById("gear") as HTMLElement);
        mountPanelResize();
        void mountFontPickers(createFontSettings, []);
        document
            .getElementById("editor-open-workspace")
            ?.addEventListener("click", () => void chooseWorkspace());
    }
    if (settings.mcp || settings.relayUrl) {
        const desktop = globalThis.__doocDesktopConnection;
        const url = desktop?.url ?? settings.relayUrl;
        void import(clientPath("/assets/mcp.js"))
            .then(async (module: typeof import("./mcp-client.js")) => {
                if (document.readyState === "loading")
                    await new Promise<void>((ready) =>
                        document.addEventListener("DOMContentLoaded", () => ready(), {
                            once: true,
                        }),
                    );
                module.attachMcp(url, !!settings.readOnly, desktop);
            })
            .catch((error: unknown) =>
                console.error("Could not load MCP connection controls", error),
            );
    }
    document.addEventListener(
        "dooc:open-workspace",
        (event) => void chooseWorkspace((event as CustomEvent<{ pane?: string }>).detail?.pane),
    );
    document
        .getElementById("open-workspace")
        ?.addEventListener("click", () => void chooseWorkspace());
    if (!rendered) {
        document.getElementById("retry-document")?.addEventListener("click", () => {
            const connection = workspaceConnection();
            void (connection ? render(connection) : start()).catch(showStartupError);
        });
        document.addEventListener("click", (event) => {
            if (
                event.defaultPrevented ||
                event.button !== 0 ||
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey ||
                !(event.target instanceof Element)
            )
                return;
            const toggle = event.target.closest("#sidebar-toggle");
            if (toggle) {
                const closed = document.body.classList.toggle("sidebar-closed");
                toggle.setAttribute("aria-expanded", String(!closed));
                const label = closed ? "Open sidebar" : "Close sidebar";
                toggle.setAttribute("title", label);
                toggle.setAttribute("aria-label", label);
                try {
                    localStorage.setItem("docs:sidebar-open", closed ? "0" : "1");
                } catch {}
                return;
            }
            const branch = event.target.closest(".nav-tree-toggle");
            if (branch) {
                const open = branch.closest(".nav-item")?.classList.toggle("open");
                branch.setAttribute("aria-expanded", String(!!open));
                return;
            }
            const link = event.target.closest<HTMLAnchorElement>("#sidebar a[href]");
            const connection = workspaceConnection();
            if (!link || !connection || link.target || link.origin !== location.origin) return;
            event.preventDefault();
            void render(connection, workspaceLink(link).href, true).catch(showStartupError);
        });
    }
    if (settings.readOnly && rendered) {
        document.addEventListener("dooc:select-workspace", (event) => {
            const { id, from, path } = (
                event as CustomEvent<{ id: string; from?: string; path?: string }>
            ).detail;
            if (from && workspaceConnection()?.id !== from) return;
            const next = workspaceConnection(id);
            if (!next) return;
            const url = workspacePage();
            if (path) url.pathname = path;
            if (next.revision) url.searchParams.set("version", next.revision.version);
            else url.searchParams.delete("version");
            if (next.manifest) url.searchParams.set("manifest", next.manifest);
            else url.searchParams.delete("manifest");
            void render(next, url.href, true).catch((error) => alert(errorText(error)));
        });
        window.addEventListener("click", (event) => {
            if (
                event.defaultPrevented ||
                event.button !== 0 ||
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey
            )
                return;
            const link =
                event.target instanceof Element
                    ? event.target.closest<HTMLAnchorElement>("a[href]")
                    : null;
            const connection = workspaceConnection();
            if (
                !link ||
                !connection ||
                link.target ||
                link.hasAttribute("download") ||
                link.origin !== location.origin
            )
                return;
            if (
                !globalThis.__doocAppNavigation &&
                link.pathname === location.pathname &&
                link.search === location.search &&
                link.hash
            )
                return;
            event.preventDefault();
            const url = workspaceLink(link);
            if (connection.revision && !url.searchParams.has("version")) {
                url.searchParams.set("version", connection.revision.version);
                if (connection.manifest && !url.searchParams.has("manifest"))
                    url.searchParams.set("manifest", connection.manifest);
            }
            void render(connection, url.href, true).catch((error) => alert(errorText(error)));
        });
        window.onpopstate = () => {
            const connection = workspaceConnection();
            if (connection) void render(connection).catch((error) => alert(errorText(error)));
        };
    }
}

async function loadStartupIcons(
    connection: WorkspaceConnection,
    params: URLSearchParams,
    nav: HTMLElement,
    signal: AbortSignal,
): Promise<void> {
    const response = await connection.fetch(`/api/nav?${params}&startup=icons`, { signal });
    if (!response.ok) return;
    const { iconImages, icons } = await response.json();
    if (signal.aborted || !nav.isConnected || !icons) return;
    const logo = document.querySelector("#site-icon-slot :is(.site-icon-variants, #site-icon)");
    if (logo && iconImages) logo.outerHTML = iconImages;
    for (const item of nav.querySelectorAll<HTMLElement>("[data-doc-id]")) {
        const icon = icons[item.dataset.docId ?? ""];
        if (typeof icon !== "string") continue;
        const fallback = item.querySelector(":scope > .nav-row > a > .nav-icon");
        if (fallback) fallback.outerHTML = icon;
    }
}

async function loadStartupLayout(
    connection: WorkspaceConnection,
    params: URLSearchParams,
    preview: HTMLElement,
    signal: AbortSignal,
): Promise<void> {
    const response = await connection.fetch(`/api/reading-layout?${params}&startup=layout`, {
        signal,
    });
    if (!response.ok) return;
    const html = await response.text();
    if (signal.aborted || !preview.isConnected || !html) return;
    const template = document.createElement("template");
    template.innerHTML = html;
    const article = template.content.querySelector("article.reading-layout");
    if (!article?.childElementCount) return;
    // Keep the provisional text separate from the interactive article.
    const first = article.firstElementChild;
    if (
        first?.matches("h1") ||
        (first?.matches("h2") && first.textContent?.trim() === preview.textContent)
    )
        preview.replaceChildren();
    preview.classList.add("reading-layout");
    preview.append(...article.childNodes);
    if (!emptyEditor) document.getElementById("client-loading")?.setAttribute("hidden", "");
}

let navigation = 0;
let pageRequest: AbortController | undefined;
async function render(
    connection: WorkspaceConnection,
    url = workspacePage().href,
    push = false,
): Promise<void> {
    const request = ++navigation;
    pageRequest?.abort();
    const controller = new AbortController();
    pageRequest = controller;
    const previous = workspaceConnection();
    const target = new URL(url, workspacePage());
    const startup = !rendered;
    const emptyPreview =
        startup && emptyEditor ? document.querySelector("main.editor-workspace") : null;
    emptyPreview?.setAttribute("aria-busy", "true");
    const main =
        rendered &&
        settings.readOnly &&
        previous?.id === connection.id &&
        target.searchParams.get("lang") === document.body.dataset.contentLanguage
            ? document.querySelector("main")
            : null;
    const focusedContent = main?.contains(document.activeElement) ? document.activeElement : null;
    if (main) {
        focusNavTree(document.getElementById("nav-groups"), target.href);
        main.setAttribute("aria-busy", "true");
    }
    const loading = main ? startNavLoading(controller.signal) : undefined;
    try {
        const version = target.searchParams.get("version");
        if (version && connection.openVersion && connection.revision?.version !== version)
            connection = await connection.openVersion(
                version,
                target.searchParams.get("manifest") ?? undefined,
            );
        else if (!version && connection.revision && connection.openVersion)
            connection = await connection.openVersion("latest");
        if (request !== navigation) return;
        selectWorkspace(connection.id);
        if (startup) {
            document.getElementById("client-start")?.setAttribute("hidden", "");
            document.getElementById("retry-document")?.setAttribute("hidden", "");
            document.getElementById("client-preview")?.remove();
            const status = document.getElementById("client-loading");
            const nav = document.getElementById("nav-groups");
            if (status) {
                status.hidden = false;
                status.textContent = "";
                status.setAttribute("aria-label", "Loading navigation…");
            }
            nav?.setAttribute("aria-busy", "true");
            const params = new URLSearchParams({ route: workspacePath(target.pathname) });
            const language = target.searchParams.get("lang");
            if (language) params.set("lang", language);
            const metadata = await connection.fetch(`/api/nav?${params}&startup=outline`, {
                signal: controller.signal,
            });
            if (!metadata.ok) throw new Error("Could not load navigation");
            const data = await metadata.json();
            if (request !== navigation) return;
            initializeThemes(data.themes, data.resource);
            if (!settings.readOnly)
                document.dispatchEvent(
                    new CustomEvent("dooc:startup-themes", { detail: data.themes }),
                );
            const title = document.getElementById("site-title");
            if (title) {
                title.textContent = title.title = data.siteTitle ?? "dooc";
                if (emptyEditor) title.setAttribute("href", "/");
            }
            if (nav) {
                document.documentElement.style.setProperty(
                    "--project-accent",
                    data.accentColor ?? "",
                );
                updateNav(nav, data.html);
                focusNavTree(nav, target.href);
                nav.removeAttribute("aria-busy");
            }
            status?.setAttribute("aria-label", "Loading page…");
            // Neither enhancement should delay or fail the complete page.
            if (status && data.pageTitle) {
                const preview = document.createElement("div");
                preview.id = "client-preview";
                preview.className = "reading-section";
                preview.dataset.readingVisible = "";
                preview.setAttribute("aria-busy", "true");
                const heading = document.createElement("h1");
                heading.textContent = data.pageTitle;
                preview.append(heading);
                if (emptyPreview) emptyPreview.querySelector(".preview-content")?.append(preview);
                else status.before(preview);
                if (data.markdown)
                    void loadStartupLayout(connection, params, preview, controller.signal).catch(
                        () => {},
                    );
            }
            if (nav)
                void loadStartupIcons(connection, params, nav, controller.signal).catch(() => {});
        }
        let response = await connection.fetch(url, { signal: controller.signal });
        if (request !== navigation) return;
        if (!response.ok) response = await connection.fetch("/", { signal: controller.signal });
        if (!response.ok) throw new Error(await response.text());
        let html = await readNavigationText(response, loading?.update, controller.signal);
        if (request !== navigation) return;
        if (settings.readOnly)
            html = html.replace(
                /<body\b([^>]*)>/i,
                '<body data-dooc-reader="true"$1><script src="/assets/client.js"></script>',
            );
        else if (settings.mcp || settings.relayUrl)
            html = html.replace(/<body\b/i, "<body data-web-mcp");
        const mounted = mountClientHtml(html);
        const nextUrl = response.url || url;
        if (push) history.pushState(null, "", applicationHref(nextUrl));
        else history.replaceState(null, "", applicationHref(nextUrl));
        rendered = true;
        if (
            main &&
            previous?.id === connection.id &&
            updateReaderPage(new DOMParser().parseFromString(mounted, "text/html"))
        ) {
            focusNavTree(document.getElementById("nav-groups"), nextUrl);
            let anchor = new URL(nextUrl, location.href).hash.slice(1);
            try {
                anchor = decodeURIComponent(anchor);
            } catch {}
            const heading = anchor ? document.getElementById(anchor) : null;
            if (
                focusedContent &&
                (document.activeElement === focusedContent ||
                    document.activeElement === document.body)
            ) {
                const destination = heading ?? main.querySelector<HTMLElement>("h1, h2") ?? main;
                destination.tabIndex = -1;
                destination.focus({ preventScroll: true });
            }
            if (heading) heading.scrollIntoView({ block: "start" });
            else main.scrollTo(0, 0);
            loading?.finish(true);
            return;
        }
        // The registry and Worker instances live on window and survive replacing the initial shell.
        document.open();
        document.write(mounted);
        document.close();
    } catch (error) {
        if (request !== navigation) return;
        if (main) focusNavTree(document.getElementById("nav-groups"), workspacePage().href);
        throw error;
    } finally {
        if (startup) controller.abort();
        if (request === navigation) {
            main?.removeAttribute("aria-busy");
            emptyPreview?.removeAttribute("aria-busy");
        }
        loading?.finish();
    }
}

attach();
function showStartupError(): void {
    document.getElementById("client-preview")?.remove();
    const status = document.getElementById("client-loading");
    if (status) {
        status.hidden = false;
        status.removeAttribute("aria-label");
        status.textContent = "Could not load the document. Retry.";
    }
    document.getElementById("nav-groups")?.removeAttribute("aria-busy");
    document.getElementById("client-start")?.removeAttribute("hidden");
    document.getElementById("retry-document")?.removeAttribute("hidden");
}

async function start(): Promise<void> {
    await fetch(clientPath("/dooc-client.json"))
        .then((response) => {
            if (!response.ok) throw new Error("Could not load workspace settings");
            return response.json();
        })
        .then(async (config: ClientSettings) => {
            settings = globalThis.__doocClientSettings = config;
            const configuredServer = typeof config.server === "string" ? config.server : "";
            if (configuredServer) {
                await render(await connectServer(configuredServer, false, settings.readOnly));
                return;
            }
            document.getElementById("document-versions")?.setAttribute("hidden", "");
            if (emptyEditor) {
                const open = document.getElementById("editor-open-workspace") as HTMLButtonElement;
                open.disabled = false;
                document.getElementById("retry-document")?.setAttribute("hidden", "");
                const status = document.getElementById("client-loading");
                if (status) status.textContent = "";
            } else await chooseWorkspace();
        });
}
if (!rendered) void start().catch(showStartupError);
