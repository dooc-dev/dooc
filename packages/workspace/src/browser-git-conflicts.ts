import git from "isomorphic-git";
import { fs } from "./browser-host.js";
import { changedFiles, type FileSnapshot, memoryFiles, replaceMemory } from "./browser-storage.js";
import {
    type BranchConflicts,
    checkBranchPair,
    checkResolutions,
    conflictText,
} from "./git-conflicts.js";
import type { GitState } from "./git-types.js";

const objectPath = /^(?:[a-f0-9]{2}\/[a-f0-9]{38}|pack\/pack-[a-f0-9]{40}\.(?:pack|idx))$/;

// A saved browser branch has its own object store. Never copy its index, configuration or drafts.
export const branchObjects = (root: string) =>
    new Map([...memoryFiles(`${root}/.git/objects`)].filter(([path]) => objectPath.test(path)));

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
        await git.writeRef({ fs, dir, ref: "refs/heads/current", value: state.head });
        await git.writeRef({ fs, dir, ref: "refs/heads/incoming", value: incoming });
        try {
            await git.merge({
                fs,
                dir,
                theirs: "incoming",
                noUpdateBranch: true,
                abortOnConflict: false,
                author: { name: "Preview", email: "preview@example.invalid" },
            });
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
            if (preview.files.length) {
                const date = async (oid: string) => {
                    const { committer } = (await git.readCommit({ fs, dir, oid })).commit;
                    // Preserve the local wall time at the commit, including seconds.
                    return new Date((committer.timestamp - committer.timezoneOffset * 60) * 1000)
                        .toISOString()
                        .slice(0, 19);
                };
                const [current, other] = await Promise.all([date(state.head), date(incoming)]);
                preview.dates = { current, incoming: other };
            }
            return preview;
        }

        const resolutions = checkResolutions(state, preview, input);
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
