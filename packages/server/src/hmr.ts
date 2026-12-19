// Watch project content for in-place reader and editor updates.
// Development tasks restart the server for application changes.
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
import { gitHeadFile } from "./workspace.js";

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

/** Coalesce atomic saves and repeated events for the same file. */
export const watchProject = (
    docsRoot: string,
    onChange: (files: string[]) => void,
    debounceMs = 60,
): { close: () => void; watchTextfiles: (files: Iterable<string>) => void } => {
    const pending = new Set<string>();
    let timer: NodeJS.Timeout | undefined;
    let closed = false;
    const note = (rel: string): void => {
        if (closed) return;
        pending.add(rel);
        if (timer) return;
        timer = setTimeout(() => {
            timer = undefined;
            const files = [...pending];
            pending.clear();
            onChange(files);
        }, debounceMs);
        timer.unref();
    };
    const watchers: ReturnType<typeof watch>[] = [];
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
            note(ignorePath);
        // The handbook shares its workspace root with the application source.
        if (!watchSource && /^(packages|plugins|scripts)\/.+\.[cm]?tsx?$/.test(path)) return;
        if (isManifestFile(path) || path.startsWith("locales/") || /(^|\/)\.gitignore$/.test(path))
            note(path);
        else if (managedFile(path) && !path.startsWith("src/") && !/\.(tmp|swp)$/.test(path))
            note(path);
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
                    if (String(name) === ".gitignore") note(".gitignore");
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
                note(".git/HEAD");
            else if (file === "info" || file === "info/exclude") note(".git/info/exclude");
            else if (file === "index" || file === "config") note(`.git/${file}`);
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
        note(".git/HEAD");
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
            const changed = () => note(file.replace(/^(\.\/)+/, ""));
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
