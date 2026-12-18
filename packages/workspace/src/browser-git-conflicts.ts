import { createTwoFilesPatch } from "diff";
import git from "isomorphic-git";
import { fs } from "./browser-host.js";
import { changedFiles, type FileSnapshot, memoryFiles, replaceMemory } from "./browser-storage.js";
import {
    appendBranchPatch,
    type BranchChange,
    type BranchComparison,
    type BranchConflicts,
    checkBranchPair,
    checkResolutions,
    conflictText,
    mergeHistory,
    skippedPaths,
} from "./git-conflicts.js";
import type { GitState } from "./git-types.js";

const objectPath = /^(?:[a-f0-9]{2}\/[a-f0-9]{38}|pack\/pack-[a-f0-9]{40}\.(?:pack|idx))$/;

// Preserve the local wall time at the commit, including seconds.
const localTime = ({ timestamp, timezoneOffset }: { timestamp: number; timezoneOffset: number }) =>
    new Date((timestamp - timezoneOffset * 60) * 1000).toISOString().slice(0, 19);

// A saved browser branch has its own object store. Never copy its index, configuration or drafts.
export const branchObjects = (root: string) =>
    new Map([...memoryFiles(`${root}/.git/objects`)].filter(([path]) => objectPath.test(path)));

const compareBranches = async (dir: string, target: string, incoming: string) => {
    const repo = { fs, dir };
    const tree = async (revision: string) => {
        const files = new Map<string, { oid: string; mode: string }>();
        const visit = async (oid: string, prefix: string) => {
            for (const entry of (await git.readTree({ ...repo, oid })).tree) {
                if (entry.type === "tree") await visit(entry.oid, `${prefix}${entry.path}/`);
                else if (entry.type === "blob") files.set(prefix + entry.path, entry);
            }
        };
        if (revision) await visit(revision, "");
        return files;
    };
    const [before, after] = await Promise.all([tree(target), tree(incoming)]);
    const diff: BranchComparison = { additions: 0, deletions: 0, files: 0, changes: [], patch: "" };
    const text = async (oid?: string) => {
        if (!oid) return "";
        const { blob } = await git.readBlob({ ...repo, oid });
        if (blob.includes(0)) return { binary: true };
        if (blob.length > 1024 * 1024) return { binary: false };
        return new TextDecoder().decode(blob);
    };
    for (const path of new Set([...before.keys(), ...after.keys()])) {
        const a = before.get(path);
        const b = after.get(path);
        if (a?.oid === b?.oid && a?.mode === b?.mode) continue;
        const change: BranchChange = { path, kind: !a ? "new" : !b ? "deleted" : "updated" };
        diff.changes.push(change);
        diff.files++;
        const [left, right] = await Promise.all([text(a?.oid), text(b?.oid)]);
        if (typeof left !== "string" || typeof right !== "string") {
            change.binary =
                (typeof left !== "string" && left.binary) ||
                (typeof right !== "string" && right.binary);
            diff.limited = true;
            continue;
        }
        const patch = createTwoFilesPatch(path, path, left, right, "target", "incoming");
        const hunk = patch.indexOf("\n@@ ");
        for (const line of hunk < 0 ? [] : patch.slice(hunk).split("\n")) {
            if (line.startsWith("+")) diff.additions++;
            if (line.startsWith("-")) diff.deletions++;
        }
        appendBranchPatch(diff, change, patch);
    }
    return diff;
};

export const browserBranchConflicts = async (
    root: string,
    state: GitState,
    input: Record<string, unknown>,
) => {
    const source = input.source as
        | { branch: string; head: string; objects: FileSnapshot }
        | undefined;
    const branch = checkBranchPair(source ? { ...state, branches: [source.branch] } : state, input);
    const incoming =
        source?.head ?? (await git.resolveRef({ fs, dir: root, ref: `refs/heads/${branch}` }));
    if (!/^[a-f0-9]{40}$/.test(incoming)) throw new Error("Invalid incoming branch.");
    const preview: BranchConflicts = { incoming, files: [] };
    // Let the merge driver write its complete result to an empty worktree.
    const dir = `/merge-${crypto.randomUUID()}`;
    try {
        await git.init({ fs, dir, defaultBranch: "current" });
        const objects = branchObjects(root);
        for (const [path, bytes] of source?.objects ?? []) {
            if (!objectPath.test(path)) throw new Error("Invalid Git object path.");
            if (!objects.has(path)) objects.set(path, bytes);
        }
        replaceMemory(`${dir}/.git/objects`, objects);
        if (input.action === "mergeHistory")
            return await mergeHistory(
                input,
                incoming,
                async (offset, limit) => {
                    const target = new Set(
                        (await git.log({ fs, dir, ref: state.head })).map(({ oid }) => oid),
                    );
                    return (await git.log({ fs, dir, ref: incoming }))
                        .filter(({ oid }) => !target.has(oid))
                        .slice(offset, offset + limit)
                        .map(({ oid, commit }) => ({
                            oid,
                            parent: commit.parent[0],
                            date: localTime(commit.committer),
                            subject: commit.message.split("\n", 1)[0] ?? "",
                        }));
                },
                (parent, oid) => compareBranches(dir, parent, oid),
            );
        await git.writeRef({ fs, dir, ref: "refs/heads/current", value: state.head });
        await git.writeRef({ fs, dir, ref: "refs/heads/incoming", value: incoming });
        try {
            const result = await git.merge({
                fs,
                dir,
                theirs: "incoming",
                noUpdateBranch: true,
                abortOnConflict: false,
                author: { name: "Preview", email: "preview@example.invalid" },
            });
            if (result.alreadyMerged) preview.alreadyMerged = true;
            else if (input.action === "resolveConflicts") {
                // Clean merges can return just an object ID, leaving the scratch tree empty.
                if (!result.oid) throw new Error("Unable to inspect this merge.");
                await git.checkout({ fs, dir, ref: result.oid, force: true });
            }
        } catch (error) {
            if (!(error instanceof git.Errors.MergeConflictError)) throw error;
            let remaining = 4 * 1024 * 1024;
            for (const path of error.data.filepaths.sort()) {
                let text = null;
                if (error.data.bothModified.includes(path)) {
                    const data = fs.readFileSync(`${dir}/${path}`) as Uint8Array;
                    if (data.length <= Math.min(remaining, 1024 * 1024)) {
                        text = conflictText(
                            new TextDecoder("utf-8", { ignoreBOM: true }).decode(data),
                            state.branch,
                            branch,
                        );
                        remaining -= data.length;
                    }
                }
                preview.files.push({ path, text });
            }
        }
        if (input.action === "checkConflicts") {
            if (input.compare) preview.diff = await compareBranches(dir, state.head, incoming);
            if (preview.files.length) {
                const date = async (oid: string) => {
                    const { committer } = (await git.readCommit({ fs, dir, oid })).commit;
                    return localTime(committer);
                };
                const [current, other] = await Promise.all([date(state.head), date(incoming)]);
                preview.dates = { current, incoming: other };
            }
            return preview;
        }

        const resolutions = checkResolutions(state, preview, input);
        const skip = skippedPaths(preview, input);
        const before = memoryFiles(root);
        const after = new Map(before);
        const tracked = new Set(await git.listFiles({ fs, dir: root }));
        for (const path of tracked) after.delete(path);
        const encoder = new TextEncoder();
        for (const [path, data] of memoryFiles(dir)) {
            if (path.startsWith(".git/")) continue;
            if (!tracked.has(path) && before.has(path))
                throw new Error(`Untracked file would be overwritten: ${path}`);
            const text = resolutions.get(path);
            after.set(path, text === undefined ? data : encoder.encode(text));
        }
        for (const path of skip) {
            // The worktree is clean, so its tracked bytes are the target's committed file.
            const kept = tracked.has(path) ? before.get(path) : undefined;
            if (kept) after.set(path, kept);
            else if (!before.has(path)) after.delete(path);
        }
        const changed = changedFiles(before, after);
        for (const [path, bytes] of objects) after.set(`.git/objects/${path}`, bytes);
        after.set(".git/MERGE_HEAD", encoder.encode(`${incoming}\n`));
        replaceMemory(root, after);
        for (const filepath of changed) {
            if (after.has(filepath)) await git.add({ fs, dir: root, filepath });
            else await git.remove({ fs, dir: root, filepath });
        }
        return { ok: true };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
};
