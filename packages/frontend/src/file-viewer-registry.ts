import type {
    FileViewerConstructor,
    FileViewerModule,
    FileViewerRelease,
} from "../../../plugins/src/index.js";
import {
    extensionManifest,
    type InlineView,
    MAX_EXTENSION_BYTES,
} from "../../engine/src/core/extension-package.js";
import { defaultViewerMap, PREVIEWERS } from "../../engine/src/core/previewers.js";
import { clientPath } from "../../workspace/src/client-path.js";
import { workspaceFetch } from "../../workspace/src/connection.js";
import {
    commitExtension,
    readBrowserExtension,
    type StoredExtension,
    storedExtensions,
} from "./extensions-store.js";

interface ViewerCode {
    hash: string;
    main: Uint8Array;
    matchesBundle?: Promise<boolean>;
}
interface InstalledViewer extends ViewerCode {
    version: string;
    inline?: InlineView;
    domains: string[];
}
export interface ViewerChoice {
    name: string;
    release?: ViewerCode;
}
export interface InlineChoice extends ViewerChoice {
    label: string;
    icon?: string;
}
interface Preferences {
    map: Record<string, string | null>;
    /** Exact domain to viewer; null leaves the URL to service plugins. */
    domains?: Record<string, string | null>;
    disabled: string[];
}
const scope = "browser-file-viewers";
// Client navigation can replace the document while retaining the same custom element registry.
const browser = globalThis as typeof globalThis & {
    __doocFileViewers?: {
        installed: Map<string, InstalledViewer>;
        definitions: Map<string, Promise<string>>;
    };
};
browser.__doocFileViewers ??= {
    installed: new Map(),
    definitions: new Map(),
};
const { installed, definitions } = browser.__doocFileViewers;
const prefix = "dooc:file-viewers:";
export const viewersChanged = () => document.dispatchEvent(new Event("dooc:file-viewers"));
const shipped = new Set<string>(PREVIEWERS.map(({ id }) => id));
let loading: Promise<void> | undefined;
const preferences = (workspace: string): Preferences => {
    try {
        const saved = JSON.parse(localStorage.getItem(prefix + workspace) ?? "null");
        if (saved?.map && Array.isArray(saved.disabled)) return saved;
    } catch {}
    return { map: {}, disabled: [] };
};
export const viewerPreferences = preferences;
export const saveViewerPreferences = (workspace: string, prefs: Preferences) => {
    localStorage.setItem(prefix + workspace, JSON.stringify(prefs));
    viewersChanged();
};
const asInstalled = (stored: StoredExtension): InstalledViewer => {
    const pkg = extensionManifest(stored.files);
    const main = pkg.files.find((file) => file.name === pkg.main);
    if (!pkg.fileViewer || pkg.name !== stored.file || !main)
        throw new Error("Invalid stored file viewer");
    return {
        version: pkg.version,
        hash: stored.hash,
        main: main.data,
        inline: pkg.inline,
        domains: pkg.domains ?? [],
    };
};
export const loadFileViewers = () =>
    (loading ??= storedExtensions(scope)
        .then((records) => {
            installed.clear();
            for (const record of records) installed.set(record.file, asInstalled(record));
            viewersChanged();
        })
        .catch(() => {
            loading = undefined;
        }));
export const viewerList = (minimum = false) =>
    [...new Set([...(minimum ? ["markdown"] : shipped), ...installed.keys()])].map((name) => ({
        name,
        bundled: shipped.has(name) && (!minimum || name === "markdown"),
        version: installed.get(name)?.version,
        hash: installed.get(name)?.hash,
        inline: installed.get(name)?.inline,
        domains: installed.get(name)?.domains ?? [],
    }));
export const inlineViews = (workspace: string, format: string): InlineChoice[] => {
    if (!installed.size) return [];
    const { disabled } = preferences(workspace);
    return [...installed].flatMap(([name, release]) =>
        release.inline?.formats.includes(format) && !disabled.includes(name)
            ? [{ ...release.inline, name, release }]
            : [],
    );
};
/** An assignment wins; otherwise a domain needs exactly one enabled viewer declaring it. */
export const domainViewer = (workspace: string, domain: string) => {
    if (!installed.size) return;
    const { domains = {}, disabled } = preferences(workspace);
    const claims = [...installed].filter(
        ([name, viewer]) => !disabled.includes(name) && viewer.domains.includes(domain),
    );
    const name = Object.hasOwn(domains, domain)
        ? domains[domain]
        : claims.length === 1
          ? claims[0]?.[0]
          : undefined;
    const release = name && !disabled.includes(name) ? installed.get(name) : undefined;
    return name && release ? { name, release } : undefined;
};
export const mappedViewer = (
    workspace: string,
    ext: string,
    record: boolean,
    minimum: boolean,
    requested?: ViewerChoice,
): ViewerChoice | undefined => {
    const prefs = preferences(workspace);
    if (
        requested &&
        !Object.hasOwn(prefs.map, ext) &&
        !prefs.disabled.includes(requested.name) &&
        (requested.release || !minimum || requested.name === "markdown")
    )
        return requested;
    const name = Object.hasOwn(prefs.map, ext)
        ? prefs.map[ext]
        : minimum
          ? ext === "md" || ext === "markdown"
              ? "markdown"
              : undefined
          : record
            ? "record"
            : defaultViewerMap.get(ext);
    if (!name || prefs.disabled.includes(name)) return;
    const release = installed.get(name);
    if (release || (shipped.has(name) && (!minimum || name === "markdown")))
        return { name, release };
};

type ViewerModule = FileViewerModule & { Header?: FileViewerConstructor };

/** Modules must run in the window that owns the custom element and its File. */
export const viewerRegistry = (page: Document) => {
    const target = page.defaultView;
    if (!target) throw new Error("File viewer requires a window");
    if (page === document)
        return { target, definitions, load: (url: string): Promise<ViewerModule> => import(url) };
    const script = page.createElement("script") as HTMLScriptElement & {
        load: (url: string) => Promise<ViewerModule>;
    };
    script.textContent = "document.currentScript.load = url => import(url)";
    page.head.append(script);
    script.remove();
    return { target, definitions: new Map<string, Promise<string>>(), load: script.load };
};

const register = (
    registry: ReturnType<typeof viewerRegistry>,
    name: string,
    release?: ViewerCode,
) => {
    const { definitions, target, load } = registry;
    const { customElements } = target;
    const key = release?.hash ?? name;
    const old = definitions.get(key);
    if (old) return old;
    const url = release
        ? URL.createObjectURL(new Blob([new Uint8Array(release.main)], { type: "text/javascript" }))
        : new URL(bundledModuleUrl(name), document.baseURI).href;
    const pending = load(url)
        .then((entry) => {
            const ctor = entry.default;
            if (typeof ctor !== "function" || !(ctor.prototype instanceof target.HTMLElement))
                throw new Error("File viewer must export an HTMLElement class");
            const tag = `dooc-viewer-${key}`;
            if (!customElements.get(tag)) customElements.define(tag, ctor);
            if (
                name === "table" &&
                entry.Header &&
                entry.Header !== ctor &&
                !customElements.get(`${tag}-header`)
            )
                customElements.define(`${tag}-header`, entry.Header);
            return tag;
        })
        .finally(() => {
            if (release) URL.revokeObjectURL(url);
        })
        .catch((error: unknown) => {
            definitions.delete(key);
            throw error;
        });
    definitions.set(key, pending);
    return pending;
};
const bundledModuleUrl = (name: string) => clientPath(`/assets/viewers/${name}.js`);
export const usesBundledMarkup = ({ name, release }: ViewerChoice) => {
    if (!release) return true;
    if (!shipped.has(name)) return false;
    // A ZIP from either npm package can contain the same module under a different release version.
    release.matchesBundle ??= fetch(bundledModuleUrl(name))
        .then(async (response) => {
            if (!response.ok) return false;
            const bytes = new Uint8Array(await response.arrayBuffer());
            return (
                bytes.length === release.main.length &&
                bytes.every((byte, index) => byte === release.main[index])
            );
        })
        .catch(() => false);
    return release.matchesBundle;
};
export const viewerTag = async (
    registry: ReturnType<typeof viewerRegistry>,
    { name, release }: ViewerChoice,
    header: boolean,
) => {
    if (!release && !shipped.has(name)) throw new Error("File viewer is unavailable");
    const tag = await register(registry, name, release);
    return header && name === "table" && registry.target.customElements.get(`${tag}-header`)
        ? `${tag}-header`
        : tag;
};
const hex = (buffer: ArrayBuffer) =>
    [...new Uint8Array(buffer)].map((value) => value.toString(16).padStart(2, "0")).join("");
export const installFileViewer = async (bytes: Uint8Array, expected?: FileViewerRelease) => {
    await loadFileViewers();
    const hash = hex(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
    if (expected && hash !== expected.sha256) throw new Error("File viewer digest mismatch");
    const pkg = await readBrowserExtension(bytes);
    if (!pkg.fileViewer) throw new Error("Choose a browser file viewer ZIP");
    if (expected && (pkg.name !== expected.name || pkg.version !== expected.version))
        throw new Error("File viewer release does not match the catalog");
    const base = installed.get(pkg.name)?.hash ?? null;
    const stored = { file: pkg.name, hash, files: pkg.files };
    const next = asInstalled(stored);
    await register(viewerRegistry(document), pkg.name, next);
    await commitExtension(scope, pkg.name, base, stored);
    installed.set(pkg.name, next);
    notifyInstalled();
};
export const removeFileViewer = async (name: string) => {
    const current = installed.get(name);
    if (!current) return;
    await commitExtension(scope, name, current.hash);
    installed.delete(name);
    notifyInstalled();
};
const notifyInstalled = () => {
    viewersChanged();
    try {
        localStorage.setItem(`${prefix}revision`, crypto.randomUUID());
    } catch {}
};
export const watchViewerPreferences = () =>
    window.addEventListener("storage", (event) => {
        if (event.key === `${prefix}revision`) {
            loading = undefined;
            void loadFileViewers();
        } else if (event.key?.startsWith(prefix)) viewersChanged();
    });
export const bundledCatalogUrl = () =>
    new URL(`${globalThis.__doocClientBase ?? ""}/assets/viewers/catalog.json`, location.href).href;
const catalogResource = (value: string, base?: string) => {
    const url = new URL(value, base);
    const catalog = bundledCatalogUrl();
    const bundled =
        url.href === catalog ||
        PREVIEWERS.some(({ id }) => url.href === new URL(`${id}.zip`, catalog).href);
    if (
        (url.protocol !== "https:" &&
            !(
                bundled &&
                (url.protocol === "http:" ||
                    (url.protocol === "file:" && globalThis.__doocClientAssets?.[url.pathname]))
            )) ||
        url.username ||
        url.password
    )
        throw new Error("Marketplace URLs require HTTPS");
    return url.href;
};
const download = async (url: string, limit: number) => {
    const resource = new URL(catalogResource(url));
    const embedded =
        resource.origin === location.origin && resource.protocol === location.protocol
            ? globalThis.__doocClientAssets?.[resource.pathname]
            : undefined;
    const response = await fetch(embedded ?? resource.href, {
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
    });
    return boundedDownload(response, limit);
};
const boundedDownload = async (response: Response, limit: number) => {
    if (!response.ok || !response.body)
        throw new Error(`Viewer request failed (${response.status})`);
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > limit) throw new Error("Download exceeds the size limit");
            chunks.push(new Uint8Array(value));
        }
    } finally {
        await reader.cancel();
    }
    return new Blob(chunks);
};
export const readViewerModule = async (source: string, workspace: string) => {
    const blob = source.startsWith("https://")
        ? await download(source, MAX_EXTENSION_BYTES)
        : await boundedDownload(
              await workspaceFetch(
                  `/api/viewer-file?file=${encodeURIComponent(source)}`,
                  undefined,
                  workspace,
              ),
              MAX_EXTENSION_BYTES,
          );
    const main = new Uint8Array(await blob.arrayBuffer());
    const hash = hex(await crypto.subtle.digest("SHA-256", main));
    return { main, hash };
};
export const viewerCatalog = async (url: string): Promise<FileViewerRelease[]> => {
    const rows: unknown = JSON.parse(await (await download(url, 1024 * 1024)).text());
    if (
        !Array.isArray(rows) ||
        rows.some(
            (row) =>
                !row ||
                typeof row.name !== "string" ||
                typeof row.version !== "string" ||
                typeof row.url !== "string" ||
                typeof row.sha256 !== "string" ||
                !/^[a-f0-9]{64}$/.test(row.sha256),
        )
    )
        throw new Error("Invalid viewer catalog");
    return rows.map((row) => ({ ...row, url: catalogResource(row.url, url) }));
};
export const installCatalogViewer = async (release: FileViewerRelease) =>
    installFileViewer(
        new Uint8Array(await (await download(release.url, MAX_EXTENSION_BYTES)).arrayBuffer()),
        release,
    );
