// HMR for the dev server (shared by preview / edit). Classifies and watches changes; serve.ts
// broadcasts them as workspace "change" events and hmr-client.ts applies them. By source:
//   data side (content/*.md, dooc.yaml, figures/*) = picked up by this module's watcher;
//           preview swaps only the main body + nav (keeping scroll). edit likewise does a partial
//           update of just the body + nav (no reload; keeps CodeMirror cursor/scroll/undo and
//           unsaved content) — only on pages where edit-client.ts registered `onContent`
//           (unregistered, e.g. the new page, reloads).
//   client bundle side (packages/frontend/src/* = bundle sources of the schema
//           graph interaction layer `/assets/graph.js`) = not imported by the server (esbuild
//           bundles them on demand), so tsx watch doesn't react → the data-side watcher picks
//           them up as "client" and triggers a reload.
//   server side (all other src/*.ts) = tsx watch restarts the whole process, so not watched.
//           The client notices the swap from the bootId difference in `hello` on reconnect and
//           reloads.
// All content events reach the editor, which compares disk contents with its saved base.
import {
    existsSync,
    lstatSync,
    readdirSync,
    readFileSync,
    realpathSync,
    unwatchFile,
    watch,
    watchFile,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { managedFile } from "../../engine/src/compiler/files.js";
import { configuredGitignore, manifestFile } from "../../engine/src/compiler/manifest.js";
import { textfilePath } from "../../engine/src/compiler/textfile.js";
import { isManifestFile } from "../../engine/src/core/content-metadata.js";
import { isDependencyDirectory } from "../../engine/src/core/files.js";
import { isRemoteTextfile } from "../../engine/src/core/textfile.js";
import { prebuilt } from "./assets.js";
import { gitHeadFile } from "./workspace.js";

/** Kind of change — content = main data, client = edit's client bundle (needs a reload). */
export type HmrKind = "content" | "client";

/**
 * Changed path (repo-root relative) → HMR kind. undefined for out-of-scope files
 * (dist output, temp files etc.).
 */
export const classifyChange = (rel: string): HmrKind | undefined => {
    const p = rel.replace(/\\/g, "/");
    // Browser-only sources are bundled per request, not imported by the server, so `tsx watch`
    // never restarts for them; classify them as "client" to trigger a reload. Everything else
    // under packages/ is server-side: the restart changes the boot id and the page reloads.
    if (
        /^packages\/frontend\/src\/.+\.(tsx?|json)$/.test(p) ||
        p === "packages/workspace/src/client.ts"
    ) {
        return "client";
    }
    // content = body text (.md) and dooc.yaml (= SoT for hierarchy and ordering).
    if (isManifestFile(p) || (p.startsWith("content/") && p.endsWith(".md"))) {
        return "content";
    }
    if (p.startsWith("locales/") && p.endsWith(".md")) return "content";
    if (p.startsWith("figures/") && /\.(svg|html|png|webp|jpe?g)$/.test(p)) {
        return "content";
    }
    // icons/<id>.svg (doc icons) is data side too = partial update.
    if (p.startsWith("icons/") && p.endsWith(".svg")) {
        return "content";
    }
    return undefined;
};

/**
 * Notification hooks the client script puts on `window.__docsHmr` (contract with edit-client.ts).
 * setDirty = shares the unsaved state,
 * onContent = hook for applying content changes in place (registered by edit-client.ts; falls
 * back to a reload if unregistered).
 */
export interface HmrBridge {
    setDirty: (v: boolean) => void;
    onContent?: (files: string[]) => void;
    updatePreview?: (target: HTMLElement, source: HTMLElement) => void;
}

const watchError = (error: NodeJS.ErrnoException) => {
    // A directory can disappear during an atomic replacement.
    if (error.code !== "ENOENT") throw error;
};

/** Native recursive watches would also subscribe to installed dependencies and Git objects. */
const watchFolders = (
    root: string,
    changed: (path: string) => void,
    descend = (_path: string, name: string) =>
        !name.startsWith(".") && !isDependencyDirectory(name),
) => {
    const folders = new Map<string, ReturnType<typeof watch>>();
    const remove = (path: string) => {
        for (const [dir, watcher] of folders)
            if (!path || dir === path || dir.startsWith(`${path}/`)) {
                watcher.close();
                folders.delete(dir);
            }
    };
    const visit = (dir: string) => {
        const absolute = join(root, dir);
        const child = (name: string) => (dir ? `${dir}/${name}` : name);
        try {
            const watcher = watch(absolute, (event, name) => {
                if (!name || folders.get(dir) !== watcher) return;
                const path = child(name);
                if (event === "rename" && descend(path, name)) {
                    if (folders.has(path)) remove(path);
                    if (lstatSync(join(root, path), { throwIfNoEntry: false })?.isDirectory())
                        visit(path);
                }
                changed(path);
            });
            watcher.on("error", watchError);
            folders.set(dir, watcher);
            for (const entry of readdirSync(absolute, { withFileTypes: true }))
                if (entry.isDirectory() && descend(child(entry.name), entry.name))
                    visit(child(entry.name));
        } catch (error) {
            watchError(error as NodeJS.ErrnoException);
        }
    };
    visit("");
    return () => remove("");
};

/**
 * Notifies data-side changes batched by kind. An editor save fires multiple events
 * (rename + change), so debounce collapses them into one. Referenced text files can be added
 * as drafts are compiled; close() releases all watchers.
 */
export const watchProject = (
    docsRoot: string,
    pkgRoot: string,
    onChange: (kind: HmrKind, files: string[]) => void,
    debounceMs = 60,
): { close: () => void; watchTextfiles: (files: Iterable<string>) => void } => {
    const pending = new Map<string, HmrKind>();
    let timer: NodeJS.Timeout | undefined;
    let closed = false;
    const flush = (): void => {
        timer = undefined;
        const byKind = new Map<HmrKind, string[]>();
        for (const [file, kind] of pending) {
            const files = byKind.get(kind);
            if (files) files.push(file);
            else byKind.set(kind, [file]);
        }
        pending.clear();
        for (const [kind, files] of byKind) {
            onChange(kind, files);
        }
    };
    const note = (rel: string, kind = classifyChange(rel)): void => {
        if (closed || !kind) {
            return;
        }
        pending.set(rel, kind);
        if (!timer) {
            timer = setTimeout(flush, debounceMs);
            timer.unref();
        }
    };
    // Skip missing folders (checkouts / test fixtures without optional asset folders) to avoid ENOENT.
    const dirs: [string, string][] = pkgRoot ? [["packages", join(pkgRoot, "packages")]] : [];
    const watchers = dirs
        .filter(([, abs]) => !prebuilt && existsSync(abs))
        .map(([dir, abs]) =>
            watch(abs, { recursive: true }, (_event, name) => {
                if (name) {
                    note(`${dir}/${String(name)}`);
                }
            }),
        );
    // Watch the directory so atomic replacements of the manifest are detected too.
    const readIgnorePath = () => {
        try {
            return configuredGitignore(docsRoot);
        } catch {
            // The manifest can be temporarily unavailable during a replacement.
            return undefined;
        }
    };
    let ignorePath = readIgnorePath();
    const watchSource = process.env.DOOC_WATCH_SOURCE !== "0";
    const stopWatchingContent = watchFolders(docsRoot, (path) => {
        if (path === ".git") {
            reconnectGit(docsRoot);
            return;
        }
        if (path === manifestFile(docsRoot)) ignorePath = readIgnorePath();
        // Moving a directory can replace the active rules without an event for the file.
        if (ignorePath && (path === ignorePath || ignorePath.startsWith(`${path}/`)))
            note(ignorePath, "content");
        // The handbook shares its workspace root with the application source.
        if (!watchSource && /^(packages|plugins|scripts)\/.+\.[cm]?tsx?$/.test(path)) return;
        if (isManifestFile(path) || path.startsWith("locales/") || /(^|\/)\.gitignore$/.test(path))
            note(path, "content");
        else if (managedFile(path) && !path.startsWith("src/") && !/\.(tmp|swp)$/.test(path))
            note(path, "content");
    });
    const textfiles = new Map<string, () => void>();
    const stopWatchingGit: (() => void)[] = [];
    const headFile = gitHeadFile(docsRoot);
    if (headFile) {
        for (let parent = realpathSync(docsRoot); !existsSync(join(parent, ".git")); ) {
            const next = dirname(parent);
            if (next === parent) break;
            parent = next;
            watchers.push(
                watch(parent, (_event, name) => {
                    if (String(name) === ".gitignore") note(".gitignore", "content");
                    if (name === ".git") reconnectGit(parent);
                }),
            );
        }
    }
    const watchMetadata = (head: string | undefined, parent: string) => {
        for (const stop of stopWatchingGit.splice(0)) stop();
        // A new repository's metadata directory can appear before Git writes HEAD.
        const directory = head ? dirname(head) : join(parent, ".git");
        if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) return;
        const common = join(directory, "commondir");
        const directories = new Set([
            directory,
            existsSync(common)
                ? resolve(directory, readFileSync(common, "utf8").trim())
                : directory,
        ]);
        const refs = (path: string) => path === "refs" || path.startsWith("refs/");
        const gitChanged = (file: string) => {
            // A whole directory can arrive or disappear before its child events are observed.
            if (
                file === "HEAD" ||
                file === "packed-refs" ||
                file === "reftable" ||
                file === "reftable/tables.list" ||
                refs(file)
            )
                note(".git/HEAD", "content");
            else if (file === "info" || file === "info/exclude")
                note(".git/info/exclude", "content");
            else if (file === "index" || file === "config") note(`.git/${file}`, "content");
        };
        for (const path of directories) {
            if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) continue;
            stopWatchingGit.push(
                watchFolders(
                    path,
                    gitChanged,
                    (dir) => refs(dir) || dir === "info" || dir === "reftable",
                ),
            );
        }
    };
    const reconnectGit = (parent: string) => {
        if (closed) return;
        try {
            watchMetadata(gitHeadFile(docsRoot), parent);
        } catch (error) {
            watchError(error as NodeJS.ErrnoException);
        }
        note(".git/HEAD", "content");
    };
    watchMetadata(headFile, docsRoot);
    for (const watcher of watchers) watcher.on("error", watchError);
    // shortcut: keep encountered file watches until shutdown; prune if sessions collect many removed references.
    const watchTextfiles = (files: Iterable<string>): void => {
        if (closed) return;
        for (const file of files) {
            if (isRemoteTextfile(file)) continue;
            try {
                textfilePath(docsRoot, file);
            } catch {
                continue;
            }
            const path = resolve(docsRoot, file);
            if (textfiles.has(path)) continue;
            const changed = () => note(file.replace(/^(\.\/)+/, ""), "content");
            // Poll referenced paths so atomic saves, deletion and creation are all detected.
            watchFile(path, { persistent: false, interval: 200 }, changed);
            textfiles.set(path, changed);
        }
    };
    const close = (): void => {
        if (closed) return;
        closed = true;
        pending.clear();
        if (timer) {
            clearTimeout(timer);
            timer = undefined;
        }
        stopWatchingContent();
        for (const stop of stopWatchingGit) stop();
        for (const w of watchers) {
            w.close();
        }
        for (const [path, listener] of textfiles) unwatchFile(path, listener);
        textfiles.clear();
    };
    return { close, watchTextfiles };
};
