import { Buffer } from "buffer/";
import { createTwoFilesPatch } from "diff";
import git from "isomorphic-git";
import http from "isomorphic-git/http/web";
import { isDependencyDirectory } from "../../engine/src/core/files.js";
import { browserBranchConflicts } from "./browser-git-conflicts.js";
import { createHash, fs } from "./browser-host.js";
import type { WorkspaceDirectory } from "./browser-storage.js";
import { readGitOrigin, runGitReview } from "./git-review.js";
import { commitMessage, defaultBranch, savedChange } from "./git-sync.js";
import {
    type GitOriginAction,
    type GitState,
    gitDiffSide,
    selectedBranchTip,
} from "./git-types.js";
import { createGithubOrigin, githubFetch, githubRepository } from "./github.js";

export interface BrowserGitOptions {
    url?: string;
    corsProxy?: string;
    username?: string;
    token?: string;
    author?: { name: string; email: string };
}
export const gitOptions = (dir: string, options: BrowserGitOptions) => ({
    fs,
    http,
    dir,
    // Only an explicitly supplied proxy may receive credentials.
    corsProxy: options.corsProxy ?? "",
    onAuth: (url: string) => {
        if (!options.token || !options.url || new URL(url).origin !== new URL(options.url).origin)
            return { cancel: true };
        return { username: options.username || "token", password: options.token };
    },
});

export const browserDefaultBranch = (root: string, branches: string[]) => {
    const path = `${root}/.git/refs/remotes/origin/HEAD`;
    const ref = fs.existsSync(path) ? String(fs.readFileSync(path)).trim() : "";
    return defaultBranch(branches, ref.match(/^ref: (refs\/remotes\/origin\/.+)$/)?.[1]);
};

export const createBrowserGit = (
    root: string,
    options: BrowserGitOptions,
    label = root.split("/").at(-1) || "Repository",
    renderDiff?: (head: string, input: Record<string, unknown>) => Promise<string>,
    storage?: WorkspaceDirectory["kind"],
) => {
    const args = gitOptions(root, options);
    const author = async () => {
        if (options.author) return options.author;
        const name = await git.getConfig({ fs, dir: root, path: "user.name" });
        const email = await git.getConfig({ fs, dir: root, path: "user.email" });
        return name && email ? { name, email } : { name: "dooc", email: "dooc@localhost" };
    };
    const remote = async () =>
        ((await git.getConfig({ fs, dir: root, path: "remote.origin.url" })) as
            | string
            | undefined) ?? options.url;
    const committedBlob = async (file: string, ref: string) => {
        try {
            const oid = await git.resolveRef({ fs, dir: root, ref });
            const { blob } = await git.readBlob({ fs, dir: root, oid, filepath: file });
            return Buffer.from(blob);
        } catch {
            return null;
        }
    };
    const base = async (file: string, ref = "HEAD"): Promise<string | null> => {
        const blob = await committedBlob(file, ref);
        try {
            return blob && new TextDecoder("utf-8", { fatal: true }).decode(blob);
        } catch {
            return null;
        }
    };
    const identity = async () => {
        const branch = (await git.currentBranch({ fs, dir: root, fullname: false })) ?? "";
        const head = await git.resolveRef({ fs, dir: root, ref: "HEAD" }).catch(() => "");
        return { branch, head };
    };
    const state = async (): Promise<GitState> => {
        const { branch, head } = await identity();
        const matrix = await git.statusMatrix({ fs, dir: root, refresh: false });
        const changes = matrix.flatMap(([path, h, w, s]) => {
            // Local directory imports omit dependencies. Only report their index changes.
            const omitted =
                storage === "directory" &&
                w === 0 &&
                path.split("/").slice(0, -1).some(isDependencyDirectory);
            if (h === s && (w === s || omitted)) return [];
            return [
                {
                    path,
                    index:
                        h === 0 && s === 0
                            ? "?"
                            : h === s
                              ? " "
                              : s === 0
                                ? "D"
                                : h === 0
                                  ? "A"
                                  : "M",
                    worktree:
                        h === 0 && s === 0 ? "?" : w === s || omitted ? " " : w === 0 ? "D" : "M",
                },
            ];
        });
        const mergeHead = fs.existsSync(`${root}/.git/MERGE_HEAD`)
            ? String(fs.readFileSync(`${root}/.git/MERGE_HEAD`)).trim()
            : "";
        const hash = createHash("sha256").update(JSON.stringify([branch, head, matrix, mergeHead]));
        for (const file of [".git/index", ".git/config"])
            if (fs.existsSync(`${root}/${file}`))
                hash.update(fs.readFileSync(`${root}/${file}`) as Uint8Array);
        for (const { path } of changes)
            if (fs.existsSync(`${root}/${path}`))
                hash.update(fs.readFileSync(`${root}/${path}`) as Uint8Array);
        const tracking = branch
            ? await git
                  .resolveRef({ fs, dir: root, ref: `refs/remotes/origin/${branch}` })
                  .catch(() => "")
            : "";
        let ahead = 0,
            behind = 0;
        if (head && tracking && head !== tracking) {
            const local = new Set((await git.log({ fs, dir: root, ref: head })).map((c) => c.oid));
            const upstream = new Set(
                (await git.log({ fs, dir: root, ref: tracking })).map((c) => c.oid),
            );
            ahead = [...local].filter((oid) => !upstream.has(oid)).length;
            behind = [...upstream].filter((oid) => !local.has(oid)).length;
        }
        return {
            localCapabilities: renderDiff ? ["diffReport", "checkConflicts"] : ["checkConflicts"],
            ...(mergeHead ? { mergeHead } : {}),
            scopedDiff: true,
            repo: label,
            branch,
            head,
            version: hash.digest("hex"),
            branches: await git.listBranches({ fs, dir: root }),
            changes,
            upstream: tracking ? `origin/${branch}` : "",
            ahead,
            behind,
        };
    };
    // Only reads which no longer touch the filesystem can leave the storage lock.
    const prepare = async (input: Record<string, unknown>) => {
        const current = await state();
        const primary = () => browserDefaultBranch(root, current.branches);
        const url = await remote();
        options.url = url;
        const remoteUrl = url?.startsWith("https://") ? new URL(url) : undefined;
        if (remoteUrl && (remoteUrl.username || remoteUrl.password))
            throw new Error(
                "Remove embedded credentials from the Git remote URL. Use the workspace server for authenticated repositories.",
            );
        const repository = url && githubRepository(url);
        if (
            url &&
            !/^https:\/\//.test(url) &&
            ["fetch", "pull", "push"].includes(String(input.action))
        )
            throw new Error(
                "Browser Git requires an HTTPS remote. Use the workspace server for SSH remotes.",
            );
        const sync = async (action: "fetch" | "pull" | "push") => {
            if (action === "pull" && (current.changes.length || current.mergeHead))
                throw new Error("Commit changes before pulling");
            if (action === "fetch")
                await git.fetch({ ...args, remote: "origin", singleBranch: false, prune: false });
            else if (action === "pull")
                await git.pull({
                    ...args,
                    remote: "origin",
                    ref: current.branch,
                    remoteRef: current.branch,
                    fastForwardOnly: true,
                    author: await author(),
                });
            else
                await git.push({
                    ...args,
                    remote: "origin",
                    ref: current.head,
                    remoteRef: current.branch,
                    force: false,
                });
        };
        const origin = repository
            ? createGithubOrigin(
                  repository,
                  githubFetch(() => options.token),
                  sync,
                  !!options.token,
              )
            : undefined;
        if (
            !["read", "branches"].includes(String(input.action)) &&
            input.version !== current.version
        )
            throw new Error("Repository changed. Reload before continuing.");
        if (["branches", "trackBranch", "deleteBranch"].includes(String(input.action))) {
            const repo = { fs, dir: root };
            const remoteBranches = remoteUrl
                ? await git.listBranches({ ...repo, remote: "origin" })
                : [];
            const tips = (prefix: string, names: string[]) =>
                Promise.all(
                    names.map(async (branch) => ({
                        branch,
                        oid: await git.resolveRef({ ...repo, ref: prefix + branch }),
                    })),
                );
            current.branchActions = {
                fetch: !!remoteUrl,
                origin: await tips(
                    "refs/remotes/origin/",
                    remoteBranches.filter(
                        (branch) => branch !== "HEAD" && !current.branches.includes(branch),
                    ),
                ),
                removable: await tips(
                    "refs/heads/",
                    current.branches.filter((branch) => branch !== current.branch),
                ),
            };
            if (input.action !== "branches") {
                const { branch, oid } = selectedBranchTip(current.branchActions, input);
                if (input.action === "trackBranch") {
                    await git.branch({ ...repo, ref: branch, object: oid });
                    await git.setConfig({
                        ...repo,
                        path: `branch.${branch}.remote`,
                        value: "origin",
                    });
                    await git.setConfig({
                        ...repo,
                        path: `branch.${branch}.merge`,
                        value: `refs/heads/${branch}`,
                    });
                } else {
                    const upstream = await git
                        .resolveRef({ ...repo, ref: `refs/remotes/origin/${branch}` })
                        .catch(() => "");
                    if (
                        oid !== upstream &&
                        oid !== current.head &&
                        !(await git.isDescendent({
                            ...repo,
                            oid: current.head,
                            ancestor: oid,
                        }))
                    )
                        throw new Error("This branch has unmerged changes.");
                    await git.deleteBranch({ ...repo, ref: `refs/heads/${branch}` });
                }
                return { ok: true };
            }
        }
        // Browser repositories publish the tip of a branch only: no earlier commit is offered.
        if (input.action === "commits") return { commits: [] };
        if (input.action === "read" || input.action === "branches") {
            current.branchSync = { defaultBranch: primary(), pull: !!remoteUrl, push: !!remoteUrl };
            if (origin && input.action === "read")
                return async () => {
                    await readGitOrigin(
                        current,
                        origin,
                        { root, branch: current.branch, head: current.head },
                        input.includePullRequests !== false,
                        input.openPullRequestsOnly === true,
                    );
                    return current;
                };
            if (url)
                current.origin = {
                    url,
                    defaultBranch: "",
                    pullRequests: [],
                    name: "Git remote",
                    capabilities: ["fetch", "pull", "push"],
                };
            return current;
        }
        if (
            input.action === "checkConflicts" ||
            input.action === "mergeHistory" ||
            input.action === "resolveConflicts"
        )
            return browserBranchConflicts(root, current, input);
        if (input.action === "diffReport" && renderDiff) return renderDiff(current.head, input);
        if (input.action === "prFiles" || input.action === "reviewPr") {
            const review = () =>
                runGitReview(origin, { root, branch: current.branch, head: current.head }, input);
            return input.action === "prFiles" ? review : review();
        }
        const path = typeof input.path === "string" ? input.path : "";
        if (["diff", "stage", "unstage"].includes(String(input.action))) {
            if (!current.changes.some((c) => c.path === path))
                throw new Error("Changed file not found");
            if (input.action === "stage") {
                if (fs.existsSync(`${root}/${path}`))
                    await git.add({ fs, dir: root, filepath: path });
                else await git.remove({ fs, dir: root, filepath: path });
            } else if (input.action === "unstage")
                await git.resetIndex({ fs, dir: root, filepath: path });
            else {
                const side = gitDiffSide(input.side);
                const staged = (
                    await git.walk({
                        fs,
                        dir: root,
                        trees: [git.STAGE()],
                        map: async (file, entries) => {
                            if (file !== path || !entries[0]) return undefined;
                            const oid = await entries[0].oid();
                            return oid
                                ? (await git.readBlob({ fs, dir: root, oid })).blob
                                : undefined;
                        },
                    })
                ).find(Boolean) as Uint8Array | undefined;
                const index = staged ? Buffer.from(staged) : Buffer.alloc(0);
                const head =
                    side === "unstaged"
                        ? index
                        : ((await committedBlob(path, "HEAD")) ?? Buffer.alloc(0));
                const data =
                    side === "staged"
                        ? index
                        : fs.existsSync(`${root}/${path}`)
                          ? Buffer.from(fs.readFileSync(`${root}/${path}`) as Uint8Array)
                          : Buffer.alloc(0);
                if ([head, index, data].some((blob) => blob.includes(0)))
                    return { diff: "Binary file" };
                if (Math.max(data.length, index.length, head.length) > 1024 * 1024)
                    return { diff: "File too large to preview" };
                const patch = (from: typeof index, to: typeof index, a: string, b: string) =>
                    from.equals(to)
                        ? ""
                        : createTwoFilesPatch(
                              path,
                              path,
                              from.toString("utf8"),
                              to.toString("utf8"),
                              a,
                              b,
                          );
                return {
                    diff:
                        patch(head, index, "HEAD", "Index") +
                        patch(index, data, "Index", "Working tree"),
                };
            }
        } else if (input.action === "autoCommit") {
            const { path } = savedChange(current, primary(), input);
            const file = `${root}/${path}`;
            if (!fs.lstatSync(file).isFile() || fs.readFileSync(file, "utf8") !== input.content)
                throw new Error("Repository changed. Reload before continuing.");
            const repo = { fs, dir: root };
            await git.add({ ...repo, filepath: path });
            const head = await git.commit({
                ...repo,
                author: await author(),
                message: `Update ${path}`,
            });
            return { ok: true, head };
        } else if (input.action === "commit") {
            const message = commitMessage(current, input);
            if (input.all === true) {
                if (!current.mergeHead && !current.changes.length)
                    throw new Error("No changes to commit");
                for (const { path, worktree } of current.changes) {
                    if (worktree === " ") continue;
                    if (fs.existsSync(`${root}/${path}`))
                        await git.add({ fs, dir: root, filepath: path });
                    else await git.remove({ fs, dir: root, filepath: path });
                }
            } else if (
                !current.mergeHead &&
                !current.changes.some((c) => ![" ", "?"].includes(c.index))
            )
                throw new Error("No staged changes");
            const head = await git.commit({
                fs,
                dir: root,
                message,
                parent: current.mergeHead ? [current.head, current.mergeHead] : undefined,
                author: await author(),
            });
            if (current.mergeHead) fs.unlinkSync(`${root}/.git/MERGE_HEAD`);
            return { ok: true, head };
        } else if (["fetch", "pull", "push"].includes(String(input.action)))
            await sync(input.action as "fetch" | "pull" | "push");
        else if (origin && ["createPr", "updatePr", "mergePr"].includes(String(input.action))) {
            const previous =
                input.action === "createPr"
                    ? undefined
                    : (
                          await origin.read(
                              { root, branch: current.branch, head: current.head },
                              true,
                          )
                      ).pullRequests.find((pr) => pr.number === input.number);
            if (
                input.action !== "createPr" &&
                (!previous || JSON.stringify(previous) !== input.revision)
            )
                throw new Error("Pull request changed. Reload before continuing.");
            if (
                input.action === "mergePr" &&
                !["merge", "squash", "rebase"].includes(String(input.method))
            )
                throw new Error("Invalid merge method");
            if (
                input.action === "createPr" &&
                (typeof input.base !== "string" ||
                    !input.base.trim() ||
                    input.base.length > 256 ||
                    typeof input.draft !== "boolean")
            )
                throw new Error("Choose a base branch and draft state");
            if (
                input.action !== "createPr" &&
                (!Number.isSafeInteger(input.number) || Number(input.number) < 1)
            )
                throw new Error("Invalid pull request number");
            if (
                input.action !== "mergePr" &&
                (typeof input.title !== "string" ||
                    !input.title.trim() ||
                    input.title.length > 256 ||
                    typeof input.body !== "string" ||
                    input.body.length > 65536)
            )
                throw new Error("Enter a title and description");
            await origin.execute({ root, branch: current.branch, head: current.head }, {
                ...input,
                previous,
            } as unknown as GitOriginAction);
        } else throw new Error("This Git operation is not available in this workspace");
        return { ok: true };
    };
    const changedTrackedFiles = async (folder: string): Promise<Set<string>> => {
        const prefix = folder ? `${folder}/` : "";
        const matrix = await git.statusMatrix({
            fs,
            dir: root,
            filepaths: folder ? [folder] : undefined,
            refresh: false,
        });
        return new Set(
            matrix
                .filter(
                    ([path, head, worktree]) =>
                        head === 1 && worktree === 2 && path.startsWith(prefix),
                )
                .map(([path]) => path.slice(prefix.length)),
        );
    };
    const execute = async (input: Record<string, unknown>) => {
        const result = await prepare(input);
        return typeof result === "function" ? result() : result;
    };
    return { identity, state, base, prepare, execute, changedTrackedFiles };
};
