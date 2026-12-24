import { isExecutableConfig } from "../core/files.js";
import { isRemoteTextfile, parseTextfileRange } from "../core/textfile.js";
import {
    dirname,
    isAbsolute,
    join,
    linkSync,
    lstatSync,
    mkdirSync,
    open,
    randomUUID,
    readFileSync,
    realpathSync,
    relative,
    renameSync,
    resolve,
    rmSync,
    sep,
    stat,
    statSync,
    writeFileSync,
} from "./host.js";
import { assertNotIgnored, withinRead } from "./ignored-files.js";
import { isRemoteSourceFile } from "./remote-manifests.js";
import { readRemoteTextfile, readRemoteTextfileAsync } from "./textfile-remote.js";

export { parseTextfileRange } from "../core/textfile.js";

/** Select whole lines, preserving their original separators and excluding the final separator. */
export const selectTextfileRange = (text: string, range?: string): string => {
    if (range === undefined) return text;
    const [start, end] = parseTextfileRange(range);
    const starts = [
        0,
        ...[...text.matchAll(/\r\n|\n|\r/g)]
            .map((match) => match.index + match[0].length)
            .filter((offset) => offset < text.length),
    ];
    const from = starts[start - 1];
    if (from === undefined) throw new Error(`range line ${start} does not exist`);
    if (starts[end - 1] === undefined) throw new Error(`range line ${end} does not exist`);
    return text.slice(from, starts[end] ?? text.length).replace(/(?:\r\n|\n|\r)$/, "");
};

/** Names that file systems resolve to `.git`, including Windows aliases and ignored characters. */
const isGitMetadata = (path: string): boolean =>
    path
        .split(/[\\/]/)
        .some((name) =>
            /^(?:\.git|git~\d+)[ .]*(?::.*)?$/i.test(
                name.replace(/[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, ""),
            ),
        );

/**
 * Embedded files must stay inside the docs root, including symlink targets. Git metadata can hold
 * credentials and commands that Git runs, so it is never workspace content.
 */
export const textfilePath = (root: string, file: string): string =>
    withinRead(`path\0${root}\0${file}`, () => resolveTextfilePath(root, file));

const resolveTextfilePath = (root: string, file: string): string => {
    if (
        !file.trim() ||
        /^[a-z][a-z\d+.-]*:/i.test(file) ||
        /[\0\r\n]/.test(file) ||
        isAbsolute(file) ||
        file.includes("\\") ||
        file.split("/").includes("..")
    )
        throw new Error("expected a relative file path inside the docs root");
    if (isGitMetadata(file)) throw new Error("Git metadata is not available as a file");
    const path = resolve(root, file);
    let ancestor = path;
    while (!lstatSync(ancestor, { throwIfNoEntry: false })) ancestor = dirname(ancestor);
    let resolvedAncestor: string;
    try {
        resolvedAncestor = realpathSync(ancestor);
    } catch {
        throw new Error("cannot resolve the file path (check symlink targets)");
    }
    const resolved = resolve(resolvedAncestor, relative(ancestor, path));
    const rel = relative(realpathSync(root), resolved);
    if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
        throw new Error("file is outside the docs root");
    if (isGitMetadata(rel)) throw new Error("Git metadata is not available as a file");
    return resolved;
};

export const readTextfile = (
    root: string,
    file: string,
    refresh = false,
    domains: readonly string[] = [],
): string => {
    let data: Uint8Array;
    if (isRemoteTextfile(file)) {
        data = readRemoteTextfile(file, domains, refresh);
    } else {
        const path = textfilePath(root, file);
        assertNotIgnored(root, file);
        if (!statSync(path).isFile()) throw new Error("expected a regular UTF-8 text file");
        data = readFileSync(path);
    }
    return decodeTextfile(data);
};

const decodeTextfile = (data: Uint8Array): string => {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    if (text.includes("\0")) throw new Error("expected a UTF-8 text file, not binary data");
    return text;
};

export const readTextfileAsync = async (
    root: string,
    file: string,
    refresh = false,
    domains: readonly string[] = [],
): Promise<string> => {
    if (isRemoteTextfile(file)) {
        return decodeTextfile(await readRemoteTextfileAsync(file, domains, refresh));
    }
    const path = textfilePath(root, file);
    assertNotIgnored(root, file);
    if (!(await stat(path)).isFile()) throw new Error("expected a regular UTF-8 text file");
    const handle = await open(path, "r");
    try {
        if (!(await handle.stat()).isFile()) throw new Error("expected a regular UTF-8 text file");
        return decodeTextfile(await handle.readFile());
    } finally {
        await handle.close();
    }
};

export const assertNotExecutable = (...paths: string[]): void => {
    if (paths.some(isExecutableConfig))
        throw new Error("This file can run code. Edit it outside dooc.");
};

/** Compare before writing; null means create only, never overwrite an existing file. */
export const writeTextfile = (
    root: string,
    file: string,
    content: string,
    base: string | null,
): boolean => {
    if (isRemoteSourceFile(file)) throw new Error("Remote document sources are read-only");
    if (/[\0\uD800-\uDFFF]/u.test(content)) throw new Error("expected UTF-8 text");
    const path = textfilePath(root, file);
    assertNotExecutable(file, relative(realpathSync(root), path));
    const exists = lstatSync(path, { throwIfNoEntry: false });
    const current = exists ? readTextfile(root, file) : null;
    if (current !== base) return false;
    mkdirSync(dirname(path), { recursive: true });
    const temp = join(dirname(path), `.textfile-${randomUUID()}.tmp`);
    try {
        writeFileSync(temp, content, {
            flag: "wx",
            mode: current === null ? 0o666 : statSync(path).mode,
        });
        if (current === null) linkSync(temp, path);
        else renameSync(temp, path);
    } finally {
        rmSync(temp, { force: true });
    }
    return true;
};
