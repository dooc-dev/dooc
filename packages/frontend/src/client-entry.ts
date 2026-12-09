import type { DocumentRevision } from "../../engine/src/core/document-version.js";
import { workspaceHttp } from "../../workspace/src/application-transport.js";
import type { BrowserGitOptions } from "../../workspace/src/browser-git.js";
import { messagePort } from "../../workspace/src/browser-port.js";
import { createWorkspaceClient, type WorkspaceClient } from "../../workspace/src/client.js";
import { clientPath, workspacePath } from "../../workspace/src/client-path.js";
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
import { updateReaderPage } from "./hmr-client.js";
import { focusNavTree } from "./nav-focus.js";
import { readNavigationText, startNavLoading } from "./nav-loading.js";
import { updateNav } from "./nav-update.js";
import { initializeThemes } from "./theme-picker.js";

const script = document.currentScript as HTMLScriptElement | null;
if (script?.src)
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
const storageDirectory = async (id: string) =>
    (
        await (
            await navigator.storage.getDirectory()
        ).getDirectoryHandle("dooc", {
            create: !settings.readOnly,
        })
    ).getDirectoryHandle(id, { create: !settings.readOnly });
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

type ClientSettings = {
    server?: string;
    runtime?: "node" | "web";
    readOnly?: boolean;
    versions?: string;
    worker?: boolean;
    relayUrl?: string;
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
let rendered = !!document.getElementById("boot") || document.body?.dataset.doocReader === "true";
let configuredServer = settings.server ?? "";

async function openBrowser(
    item: SavedWorkspace,
    directory: FileSystemDirectoryHandle,
    git: BrowserGitOptions,
    initial: Record<string, unknown> = {},
): Promise<WorkspaceConnection> {
    const existing = workspaceConnections().find((connection) => connection.id === item.id);
    if (existing) return existing;
    const worker = new Worker(clientPath("/assets/workspace-worker.js"));
    const port = messagePort(worker);
    let disconnected = () => {};
    port.closed = (handler) => {
        disconnected = handler;
    };
    worker.addEventListener("error", () => disconnected());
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
                        disconnected();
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
        const result = await client.request<{ source: { protocol: string; branch?: string } }>(
            "initialize",
            {
                directory,
                manifest: item.manifest,
                label: item.name,
                git,
                versions: settings.versions,
                ...initial,
            },
        );
        item.branch = result.source.branch;
        const connection: WorkspaceConnection = {
            id: item.id,
            label: item.branch || item.name,
            family: item.family,
            branch: item.branch,
            readOnly: settings.readOnly,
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
                disconnected();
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
        disconnected();
        throw error;
    }
}

const chooserStyle = `.workspace-dialog{color:var(--c-fg,#272727);background:var(--c-bg1,#fafaf8);border:1px solid var(--c-line,#d5d5d0);border-radius:8px;width:min(600px,calc(100vw - 32px));padding:24px;font:14px/1.5 system-ui;max-height:85vh;overflow:auto}.workspace-dialog::backdrop{background:#0005}.workspace-dialog h1{font-size:20px;margin:0 0 8px}.workspace-dialog p{margin:0 0 18px}.workspace-dialog form{display:grid;gap:14px}.workspace-dialog label{display:grid;gap:5px}.workspace-dialog input,.workspace-dialog select,.workspace-dialog button{font:inherit;color:inherit;background:var(--c-bg1,#fff);border:1px solid var(--c-line,#bcbcb6);border-radius:4px;padding:8px;min-width:0}.workspace-dialog select:focus-visible{outline:none;background:var(--c-raised,#eee)}.workspace-dialog details>div{display:grid;gap:12px;padding:14px 0}.workspace-dialog summary{cursor:pointer}.workspace-dialog .workspace-actions{display:flex;gap:8px;justify-content:flex-end}.workspace-dialog button[type=submit]{background:var(--c-fg,#222);color:var(--c-bg1,#fff)}.workspace-dialog [role=status]{white-space:pre-wrap;margin:0}.workspace-dialog [role=status][data-error]{color:var(--c-danger,#b42318)}.workspace-dialog [hidden]{display:none!important}`;

async function chooseWorkspace(pane?: string): Promise<void> {
    if (document.querySelector(".workspace-dialog")) return;
    document.getElementById("client-loading")?.remove();
    document.getElementById("client-start")?.removeAttribute("hidden");
    const dialog = document.createElement("dialog");
    dialog.className = "workspace-dialog";
    dialog.innerHTML = `<style>${chooserStyle}</style><h1>Open a workspace</h1><p>Choose where your documents live. Each preview pane keeps its own workspace and branch.</p><form><label>Workspace<select name="mode"><option value="folder">Local folder</option><option value="new">New browser workspace</option><option value="saved">Saved browser workspace</option><option value="clone">Clone Git repository</option><option value="server">Connect to dooc server</option></select></label><label data-modes="new clone">Name<input name="name" value="My documents" maxlength="80"></label><label data-modes="saved">Saved workspace<select name="saved"></select></label><label data-modes="folder clone saved">Manifest path<input name="manifest" value="dooc.yaml" placeholder="docs/dooc.yaml"></label><p data-modes="folder">Choose the repository folder, including .git when using Git. Files are saved directly to this folder.</p><p data-modes="new clone saved">Files are kept in this browser's storage. Clearing site data removes them; push Git changes or download files you need to keep.</p><label data-modes="new clone">Git HTTPS URL (optional for a new workspace)<input name="url" type="url" placeholder="https://github.com/owner/repository.git"></label><label data-modes="server">Server socket<input name="server" placeholder="ws://localhost:3000/server" required></label><details data-modes="folder new clone saved"><summary>Git identity and authentication</summary><div><label>Author name<input name="author" autocomplete="name"></label><label>Author email<input name="email" type="email" autocomplete="email"></label><label>Username<input name="username" autocomplete="off"></label><label>Access token<input name="token" type="password" autocomplete="off"></label><p>The token stays in memory until this page closes.</p><label>Git CORS proxy URL (optional)<input name="proxy" type="url" placeholder="https://your-git-proxy.example"></label><p>Git remotes must allow browser requests. A proxy you choose can receive repository data and Git credentials.</p></div></details><p role="status" aria-live="polite"></p><div class="workspace-actions"><button type="button" name="cancel">Cancel</button><button type="submit">Open workspace</button></div></form>`;
    const form = dialog.querySelector("form") as HTMLFormElement;
    const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const mode = input("mode");
    const status = dialog.querySelector("[role=status]") as HTMLElement;
    const savedSelect = input("saved") as unknown as HTMLSelectElement;
    for (const option of Array.from((mode as unknown as HTMLSelectElement).options)) {
        if (
            (settings.runtime === "node" && option.value !== "server") ||
            (settings.runtime === "web" && option.value === "server") ||
            (settings.readOnly && ["new", "clone"].includes(option.value))
        )
            option.remove();
    }
    if (settings.readOnly) {
        dialog.querySelector("details")?.remove();
        const folder = dialog.querySelector('[data-modes="folder"]');
        if (folder)
            folder.textContent = "Choose a folder to read. This reader does not change its files.";
    }
    for (const row of saved())
        savedSelect.add(new Option(`${row.name}${row.branch ? ` / ${row.branch}` : ""}`, row.id));
    input("server").value =
        configuredServer ||
        localStorage.getItem("dooc.client.server") ||
        "ws://localhost:3000/server";
    if (!settings.readOnly) {
        input("author").value = localStorage.getItem("dooc.git.author") || "";
        input("email").value = localStorage.getItem("dooc.git.email") || "";
    }
    const update = () => {
        for (const element of dialog.querySelectorAll<HTMLElement>("[data-modes]")) {
            element.hidden = !element.dataset.modes?.split(" ").includes(mode.value);
            for (const field of element.querySelectorAll<HTMLInputElement>("input,select"))
                field.disabled = element.hidden;
        }
    };
    mode.onchange = update;
    mode.value = configuredServer
        ? "server"
        : saved().length
          ? "saved"
          : typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker ===
              "function"
            ? "folder"
            : "new";
    if (!mode.value) mode.value = (mode as unknown as HTMLSelectElement).options[0]?.value ?? "";
    update();
    input("cancel").onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    form.onsubmit = (event) => {
        event.preventDefault();
        const action = mode.value;
        const picker = (
            window as Window & {
                showDirectoryPicker?: (options: {
                    mode: string;
                }) => Promise<FileSystemDirectoryHandle>;
            }
        ).showDirectoryPicker;
        // Invoke the picker before any await so the browser still sees the user's click.
        const picked =
            action === "folder"
                ? picker?.call(window, { mode: settings.readOnly ? "read" : "readwrite" })
                : undefined;
        void picked?.catch(() => {});
        status.textContent = "Opening workspace…";
        delete status.dataset.error;
        const button = form.querySelector("button[type=submit]") as HTMLButtonElement;
        button.disabled = true;
        void (async () => {
            let connection: WorkspaceConnection;
            if (action === "server")
                connection = await connectServer(input("server").value, false, settings.readOnly);
            else {
                if (settings.worker === false)
                    throw new Error(
                        "The browser workspace backend is not included. Enable --server when building or running this client.",
                    );
                const url = input("url").value.trim();
                const corsProxy = input("proxy")?.value.trim() ?? "";
                for (const value of [
                    ["clone", "new"].includes(action) ? url : "",
                    corsProxy,
                ].filter(Boolean)) {
                    const parsed = new URL(value);
                    if (parsed.protocol !== "https:" || parsed.username || parsed.password)
                        throw new Error(
                            "Git and proxy addresses must use HTTPS without credentials in the URL",
                        );
                }
                const author = input("author")?.value.trim() ?? "",
                    email = input("email")?.value.trim() ?? "";
                if ((author && !email) || (!author && email))
                    throw new Error("Enter both Git author name and email");
                const git: BrowserGitOptions = {
                    ...(["clone", "new"].includes(action) && url ? { url } : {}),
                    ...(corsProxy ? { corsProxy } : {}),
                    ...(author ? { author: { name: author, email } } : {}),
                    username: input("username")?.value,
                    token: input("token")?.value,
                };
                if (!settings.readOnly) {
                    localStorage.setItem("dooc.git.author", author);
                    localStorage.setItem("dooc.git.email", email);
                }
                const id = crypto.randomUUID();
                const previous =
                    action === "saved"
                        ? saved().find((row) => row.id === savedSelect.value)
                        : undefined;
                if (action === "saved" && !previous) throw new Error("Choose a saved workspace");
                const item: SavedWorkspace = previous ?? {
                    id,
                    name: input("name").value.trim() || "Documents",
                    manifest: input("manifest").value || "dooc.yaml",
                    family: id,
                };
                let directory: FileSystemDirectoryHandle;
                if (action === "folder") {
                    if (!picked)
                        throw new Error(
                            "This browser does not support local folder access. Use browser storage or connect to the Node server.",
                        );
                    directory = await picked;
                    item.name = directory.name;
                } else directory = await storageDirectory(item.id);
                connection = await openBrowser(item, directory, git, {
                    create: action === "new",
                    clone: action === "clone",
                });
                if (action !== "folder") {
                    remember(item);
                    localStorage.setItem("dooc.client.active", item.id);
                }
            }
            if (rendered) dialog.close();
            if (rendered)
                document.dispatchEvent(
                    new CustomEvent("dooc:select-workspace", {
                        detail: { id: connection.id, pane },
                    }),
                );
            else await render(connection);
        })()
            .catch((error) => {
                status.textContent = errorText(error);
                status.dataset.error = "true";
            })
            .finally(() => {
                button.disabled = false;
            });
    };
    document.body.append(dialog);
    dialog.showModal();
}

function attach(): void {
    mountEditorButtons();
    mountClientLinks();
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
                module.attachMcp(url, !!settings.readOnly, chooserStyle, desktop);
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
            void render(connection, link.href, true).catch(showStartupError);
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
            const url = new URL(location.href);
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
            if (link.pathname === location.pathname && link.search === location.search && link.hash)
                return;
            event.preventDefault();
            const url = new URL(link.href);
            if (connection.revision && !url.searchParams.has("version"))
                url.searchParams.set("version", connection.revision.version);
            void render(connection, url.href, true).catch((error) => alert(errorText(error)));
        });
        window.onpopstate = () => {
            const connection = workspaceConnection();
            if (connection) void render(connection).catch((error) => alert(errorText(error)));
        };
    }
}
let navigation = 0;
let pageRequest: AbortController | undefined;
async function render(
    connection: WorkspaceConnection,
    url = location.href,
    push = false,
): Promise<void> {
    const request = ++navigation;
    pageRequest?.abort();
    const controller = new AbortController();
    pageRequest = controller;
    const previous = workspaceConnection();
    const target = new URL(url, location.origin);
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
        if (!rendered) {
            document.getElementById("client-start")?.setAttribute("hidden", "");
            const status = document.getElementById("client-loading");
            const nav = document.getElementById("nav-groups");
            if (status) status.textContent = "Loading navigation…";
            nav?.setAttribute("aria-busy", "true");
            const params = new URLSearchParams({ route: workspacePath(target.pathname) });
            const language = target.searchParams.get("lang");
            if (language) params.set("lang", language);
            const metadata = await connection.fetch(`/api/nav?${params}`, {
                signal: controller.signal,
            });
            if (!metadata.ok) throw new Error("Could not load navigation");
            const data = await metadata.json();
            if (request !== navigation) return;
            initializeThemes(data.themes);
            const title = document.getElementById("site-title");
            if (title) title.textContent = title.title = data.siteTitle ?? "dooc";
            const icon = document.getElementById("site-icon") as HTMLImageElement | null;
            if (icon && data.siteIcon) {
                icon.src = data.siteIcon;
                icon.hidden = false;
            }
            if (nav) {
                updateNav(nav, data.html);
                focusNavTree(nav, target.href);
                nav.removeAttribute("aria-busy");
            }
            if (status) status.textContent = "Loading page…";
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
        const mounted = mountClientHtml(html);
        const nextUrl = response.url || url;
        if (push) history.pushState(null, "", nextUrl);
        else history.replaceState(null, "", nextUrl);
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
        if (main) focusNavTree(document.getElementById("nav-groups"), location.href);
        throw error;
    } finally {
        if (request === navigation) main?.removeAttribute("aria-busy");
        loading?.finish();
    }
}

attach();
function showStartupError(): void {
    const status = document.getElementById("client-loading");
    if (status) status.textContent = "Could not load the document. Retry.";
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
            configuredServer = typeof config.server === "string" ? config.server : "";
            if (configuredServer) {
                await render(await connectServer(configuredServer, false, settings.readOnly));
                return;
            }
            if (config.runtime === "web" && (config.mcp || config.relayUrl)) {
                const item = saved().find(
                    (row) => row.id === localStorage.getItem("dooc.client.active"),
                );
                if (item) {
                    try {
                        const connection = await openBrowser(
                            item,
                            await storageDirectory(item.id),
                            {},
                        );
                        await render(connection);
                        return;
                    } catch (error) {
                        console.error("Could not reopen the saved workspace", error);
                    }
                }
            }
            return chooseWorkspace();
        });
}
if (!rendered) void start().catch(showStartupError);
