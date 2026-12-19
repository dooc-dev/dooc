import { execFile } from "node:child_process";
import { isDeepStrictEqual, promisify } from "node:util";
import { manifestFile, parseManifestText } from "../../engine/src/compiler/manifest.js";
import { textfilePath } from "../../engine/src/compiler/textfile.js";
import type { SubformatCollection } from "../../engine/src/core/subformats.js";
import { git, parseGitChanges } from "./git.js";
import { gitHeadFile, gitSignature } from "./workspace.js";

export async function changedTrackedFiles(root: string): Promise<Set<string>> {
    if (!gitHeadFile(root)) return new Set();
    const head = (await git(root, ["rev-parse", "--revs-only", "HEAD"])).trim();
    if (!head) return new Set();
    const paths = await git(root, [
        "diff",
        "--relative",
        "--name-only",
        "-z",
        "--no-renames",
        "--no-ext-diff",
        "--diff-filter=MTU",
        head,
        "--",
        ".",
    ]);
    return new Set(paths.split("\0").filter(Boolean));
}

// Git answers are reused until the metadata they were read from changes (see gitSignature).
const memo = new Map<string, { signature: string; values: Map<string, Promise<unknown>> }>();
const remember = <T>(
    scope: string,
    signature: string | undefined,
    key: string,
    read: () => Promise<T>,
): Promise<T> => {
    if (signature === undefined) return read();
    let entry = memo.get(scope);
    // Base texts of visited files accumulate under one HEAD; start over past a generous bound.
    if (entry?.signature !== signature || entry.values.size > 500) {
        entry = { signature, values: new Map() };
        memo.set(scope, entry);
    }
    const values = entry.values;
    const cached = values.get(key);
    if (cached) return cached as Promise<T>;
    const value = read();
    values.set(key, value);
    // Share ongoing work but allow a later request to retry failed lookups.
    const discard = () => {
        if (values.get(key) === value) values.delete(key);
    };
    void value.then((result) => {
        if (result === null) discard();
    }, discard);
    return value;
};

/**
 * `revision` identifies the working tree contents (filesSnapshot); with it the status is reused
 * until the files, the index or HEAD change.
 */
export const gitFileChanges = (
    root: string,
    revision?: string,
): Promise<Map<string, "added" | "modified">> => {
    const signature = revision === undefined ? undefined : gitSignature(root, true);
    return remember(
        `status|${root}`,
        signature === undefined ? undefined : `${signature}|${revision}`,
        "",
        () => readGitFileChanges(root),
    );
};

const runGit = promisify(execFile);
const readOptions = { encoding: "utf8", timeout: 2_000, maxBuffer: 5_000_000 } as const;
const readGitFileChanges = async (root: string) => {
    const changes = new Map<string, "added" | "modified">();
    const read = async (...args: string[]) =>
        (await runGit("git", ["--no-optional-locks", "-C", root, ...args], readOptions)).stdout;
    try {
        const [directory, status] = await Promise.all([
            read("rev-parse", "--show-prefix"),
            read(
                "status",
                "--porcelain=v1",
                "-z",
                "--untracked-files=all",
                "--no-renames",
                "--",
                ".",
            ),
        ]);
        const prefix = directory.trimEnd();
        for (const change of parseGitChanges(status)) {
            if (!change.path.startsWith(prefix)) continue;
            changes.set(
                change.path.slice(prefix.length),
                /[?A]/.test(change.index + change.worktree) ? "added" : "modified",
            );
        }
    } catch {
        // Git metadata is optional; unavailable repositories keep neutral cards.
    }
    return changes;
};

// cat-file returns a header followed by the original blob and one record separator.
// A missing object also covers a new file and the first commit of an unborn branch.
const blobText = (output: string): string | null => {
    const end = output.indexOf("\n");
    const header = output.slice(0, end);
    if (header.endsWith(" missing")) return "";
    return /^[a-f\d]+ blob \d+$/.test(header) ? output.slice(end + 1, -1) : null;
};
/** Compare against HEAD so saving or staging does not clear the editor's changes. */
export const gitBaseText = async (root: string, file: string): Promise<string | null> => {
    try {
        textfilePath(root, file);
    } catch {
        return null;
    }
    return remember(`head|${root}`, gitSignature(root), file, async () => {
        try {
            const read = runGit("git", ["-C", root, "cat-file", "--batch"], readOptions);
            read.child.stdin?.on("error", () => {});
            read.child.stdin?.end(`HEAD:./${file}\n`);
            return blobText((await read).stdout);
        } catch {
            return null;
        }
    });
};

export const readSubformatChanges = async (root: string, revision?: string) => {
    const file = manifestFile(root);
    const [changes, raw] = await Promise.all([
        gitFileChanges(root, revision),
        gitBaseText(root, file),
    ]);
    const base = raw === null ? undefined : parseManifestText(raw, file);
    return (collections: SubformatCollection[]) => {
        for (const collection of collections) {
            const previous = base?.subformats?.find((item) => item.ext === collection.ext);
            collection.baseLayouts =
                base && !base.errors.length ? (previous?.layouts ?? {}) : undefined;
            collection.change =
                base && !base.errors.length && !previous
                    ? "added"
                    : previous &&
                        (previous.format !== collection.format ||
                            previous.schema !== collection.schema ||
                            !isDeepStrictEqual(previous.layouts ?? {}, collection.layouts ?? {}))
                      ? "modified"
                      : changes.get(collection.schema);
            for (const record of collection.records) record.change = changes.get(record.file);
        }
    };
};
