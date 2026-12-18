import {
    appendBranchPatch,
    type BranchComparison,
    type BranchConflicts,
    checkBranchPair,
    checkResolutions,
    conflictText,
    mergeHistory,
    skippedPaths,
} from "../../workspace/src/git-conflicts.js";
import type { GitState } from "../../workspace/src/git-types.js";

type Git = (root: string, args: string[], input?: string) => Promise<string>;

const compareBranches = async (git: Git, root: string, target: string, incoming: string) => {
    const args = ["--no-ext-diff", "--no-textconv", "--no-renames", target, incoming, "--"];
    const stats = await git(root, ["diff", "--raw", "--numstat", "-z", ...args]);
    const diff: BranchComparison = { additions: 0, deletions: 0, files: 0, changes: [], patch: "" };
    // Raw status/path pairs precede the numstat records. NUL delimiters preserve unusual names.
    const records = stats.split("\0");
    const sections: number[] = [];
    let section = 0;
    for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (!record) continue;
        if (record.startsWith(":")) {
            const status = record.at(-1);
            const path = records[++i];
            if (!path) throw new Error("Invalid diff path.");
            diff.changes.push({
                path,
                kind: status === "A" ? "new" : status === "D" ? "deleted" : "updated",
            });
            sections.push(section);
            // A type change produces separate delete and create patch sections.
            section += status === "T" ? 2 : 1;
            continue;
        }
        const [added, removed] = record.split("\t", 2);
        diff.additions += Number(added) || 0;
        diff.deletions += Number(removed) || 0;
    }
    diff.files = diff.changes.length;
    if (!diff.files) return diff;
    // A large patch must not prevent a conflict preview or an exact line count.
    if (diff.additions + diff.deletions > 20_000) diff.limited = true;
    else {
        try {
            const patch = await git(root, ["diff", "--no-color", ...args]);
            const offsets = Array.from(patch.matchAll(/^diff --git /gm), (match) => match.index);
            diff.changes.forEach((change, i) => {
                const index = sections[i];
                if (index === undefined) return;
                const start = offsets[index];
                if (start === undefined) return;
                const end = offsets[sections[i + 1] ?? section] ?? patch.length;
                appendBranchPatch(diff, change, patch.slice(start, end));
            });
        } catch {
            diff.limited = true;
        }
    }
    return diff;
};

export const branchConflicts = async (
    git: Git,
    root: string,
    state: GitState,
    input: Record<string, unknown>,
) => {
    const branch = checkBranchPair(state, input);
    const incoming = (
        await git(root, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`])
    ).trim();
    if (input.action === "mergeHistory")
        return mergeHistory(
            input,
            incoming,
            async (offset, limit) => {
                const log = await git(root, [
                    "log",
                    "--no-show-signature",
                    "--no-notes",
                    `--skip=${offset}`,
                    `--max-count=${limit}`,
                    "--format=%H%x09%P%x09%cI%x09%s",
                    `${state.head}..${incoming}`,
                    "--",
                ]);
                return log
                    .split("\n")
                    .filter(Boolean)
                    .map((line) => {
                        const [oid = "", parents = "", date = "", ...subject] = line.split("\t");
                        return {
                            oid,
                            parent: parents.split(" ")[0],
                            date,
                            subject: subject.join("\t"),
                        };
                    });
            },
            async (parent, oid) => {
                const before =
                    parent || (await git(root, ["hash-object", "-t", "tree", "--stdin"])).trim();
                return compareBranches(git, root, before, oid);
            },
        );
    // In stdin mode conflicts are a result (0), distinct from command failure.
    const [clean, tree, ...records] = (
        await git(
            root,
            [
                "-c",
                "merge.conflictStyle=merge",
                "merge-tree",
                "--write-tree",
                "--stdin",
                "-z",
                "--no-messages",
            ],
            `${state.head} ${incoming}\n`,
        )
    ).split("\0");
    const stages = records.filter(Boolean);
    if (!tree || (clean !== "1" && (clean !== "0" || !stages.length)))
        throw new Error("Unable to inspect this merge.");
    const paths = new Map<string, string[]>();
    for (const record of stages) {
        const tab = record.indexOf("\t");
        const path = record.slice(tab + 1);
        if (tab < 0 || !path || path.includes("\uFFFD")) throw new Error("Invalid conflict path.");
        const entries = paths.get(path) ?? [];
        entries.push(record.slice(0, tab));
        paths.set(path, entries);
    }
    const preview: BranchConflicts = { incoming, files: [] };
    if (!paths.size && !(await git(root, ["rev-list", "-1", `${state.head}..${incoming}`])))
        preview.alreadyMerged = true;
    let remaining = 4 * 1024 * 1024;
    for (const [path, entries] of paths) {
        let text = null;
        if (
            entries.every((entry) => /^100(644|755) /.test(entry)) &&
            entries.some((entry) => entry.endsWith(" 2")) &&
            entries.some((entry) => entry.endsWith(" 3"))
        ) {
            const blob = `${tree}:${path}`;
            const size = Number(await git(root, ["cat-file", "-s", blob]));
            if (size <= Math.min(remaining, 1024 * 1024)) {
                text = conflictText(
                    await git(root, ["cat-file", "blob", blob]),
                    state.branch,
                    branch,
                );
                remaining -= size;
            }
        }
        preview.files.push({ path, text });
    }
    if (input.action === "checkConflicts") {
        if (input.compare) preview.diff = await compareBranches(git, root, state.head, incoming);
        if (preview.files.length) {
            const [current, other] = (
                await git(root, [
                    "log",
                    "--no-walk=unsorted",
                    "--format=%cI",
                    state.head,
                    incoming,
                    "--",
                ])
            )
                .trim()
                .split("\n")
                .map((date) => date.slice(0, 19));
            if (current && other) preview.dates = { current, incoming: other };
        }
        return preview;
    }

    const resolutions = checkResolutions(state, preview, input);
    const skip = skippedPaths(preview, input);
    const index: string[] = [];
    for (const [path, text] of resolutions) {
        const mode = (await git(root, ["ls-tree", "-z", tree, "--", path])).split(" ")[0];
        if (mode !== "100644" && mode !== "100755") throw new Error("Unsupported conflict.");
        const oid = (await git(root, ["hash-object", "-w", "--stdin"], text)).trim();
        index.push(`${mode} ${oid}\t${path}\0`);
    }
    // Let Git handle the worktree, clean paths, filters and pending merge metadata.
    // A conflicted merge exits nonzero. Only resolve the exact stages we previewed.
    const [head, tip] = (await git(root, ["rev-parse", "HEAD", `refs/heads/${branch}`]))
        .trim()
        .split("\n");
    if (
        head !== state.head ||
        tip !== incoming ||
        (await git(root, ["branch", "--show-current"])).trim() !== state.branch ||
        (await git(root, ["status", "--porcelain=v1", "--untracked-files=all"]))
    )
        throw new Error("Repository changed. Reload before continuing.");
    const mergeError = await git(root, [
        "-c",
        "rerere.enabled=false",
        "merge",
        "--no-ff",
        "--no-commit",
        "--no-autostash",
        "--no-overwrite-ignore",
        incoming,
    ]).catch((error: Error) => error);
    if (!stages.length && mergeError instanceof Error) throw mergeError;
    const unmerged = (await git(root, ["ls-files", "-u", "-z"])).split("\0").filter(Boolean);
    if (unmerged.sort().join("\0") !== stages.sort().join("\0")) {
        if (mergeError instanceof Error) throw mergeError;
        throw new Error("Unexpected merge state. Check Git status.");
    }
    const mergeHead = (await git(root, ["rev-parse", "--verify", "MERGE_HEAD"])).trim();
    if (mergeHead !== incoming) throw new Error("Unexpected merge state. Check Git status.");
    for (const path of skip) {
        // Keep the target's side: its committed file, or no file when the change adds one.
        const kept = await git(root, ["cat-file", "-e", `${state.head}:${path}`]).then(
            () => true,
            () => false,
        );
        if (kept) await git(root, ["checkout", state.head, "--", path]);
        else if (await git(root, ["ls-files", "-z", "--", path]))
            await git(root, ["rm", "--force", "--quiet", "--", path]);
    }
    if (!index.length) return { ok: true };
    await git(root, ["update-index", "-z", "--index-info"], index.join(""));
    await git(
        root,
        ["checkout-index", "--force", "-z", "--stdin"],
        `${[...resolutions.keys()].join("\0")}\0`,
    );
    return { ok: true };
};
