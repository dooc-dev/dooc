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
