import type { ProjectFile } from "../../engine/src/compiler/files.js";

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export const parentDirectory = (path: string): string =>
    path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** Immediate children by project-relative directory, in Files view order. */
export function fileTree(paths: Iterable<string>): Map<string, string[]> {
    const children = new Map<string, string[]>();
    const seen = new Set<string>();
    for (let path of paths) {
        while (path && !seen.has(path)) {
            seen.add(path);
            const dir = parentDirectory(path);
            const list = children.get(dir);
            if (list) list.push(path);
            else children.set(dir, [path]);
            path = dir;
        }
    }
    for (const list of children.values())
        list.sort(
            (a, b) => Number(children.has(b)) - Number(children.has(a)) || names.compare(a, b),
        );
    return children;
}

export type FileRow = { path: string; folder: boolean; depth: number };

/** Sort and total the tree once per workspace snapshot, including closed folders. */
export function indexFiles(files: readonly ProjectFile[]) {
    const sizes = new Map<string, number>();
    const extensions = new Set<string>();
    for (const { path, size, extension } of files) {
        sizes.set(path, size);
        for (let dir = parentDirectory(path); dir; dir = parentDirectory(dir))
            sizes.set(dir, (sizes.get(dir) ?? 0) + size);
        if (extension && path.toLowerCase().endsWith(`.${extension}`)) extensions.add(extension);
    }
    const children = fileTree(sizes.keys());
    const rows = (opened: ReadonlySet<string>, query: string): FileRow[] => {
        const matches = new Set<string>();
        if (query) {
            for (const file of files) {
                if (!file.path.toLowerCase().includes(query)) continue;
                for (let path = file.path; path && !matches.has(path); path = parentDirectory(path))
                    matches.add(path);
            }
        }
        const result: FileRow[] = [];
        const walk = (dir: string, depth: number) => {
            for (const path of children.get(dir) ?? []) {
                if (query && !matches.has(path)) continue;
                const folder = children.has(path);
                result.push({ path, folder, depth });
                if (folder && (opened.has(path) || query)) walk(path, depth + 1);
            }
        };
        walk("", 0);
        return result;
    };
    return { sizes, extensions: [...extensions].sort(), rows };
}
