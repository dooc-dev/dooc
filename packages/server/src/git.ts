import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, readlink, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { manifestFile } from "../../engine/src/compiler/manifest.js";
import { gitDiffHtml } from "../../frontend/src/document-diff-report.js";
import { readGitOrigin, runGitReview } from "../../workspace/src/git-review.js";
import { commitMessage, defaultBranch, savedChange } from "../../workspace/src/git-sync.js";
import type {
    GitBranchActions,
    GitChange,
    GitContext,
    GitOrigin,
    GitOriginAction,
    GitState,
} from "../../workspace/src/git-types.js";
import { gitDiffSide, gitMergeMethod, selectedBranchTip } from "../../workspace/src/git-types.js";
import { createDocumentVersions } from "./document-versions.js";
import { branchConflicts } from "./git-conflicts.js";
import { nativeGitOrigin } from "./git-origin.js";
import { readWorkspaceSource } from "./workspace.js";

export const nativeDefaultBranch = async (root: string, branches: string[]) =>
    defaultBranch(
        branches,
        (
            await git(root, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"]).catch(() => "")
        ).trim(),
    );

export const git = (root: string, args: string[], input = ""): Promise<string> =>
    new Promise((resolve, reject) => {
        const child = execFile(
            "git",
            // Stash uses pathspec magic internally when cleaning its saved untracked files.
            [
                args[0] === "stash" ? "--no-literal-pathspecs" : "--literal-pathspecs",
                "-C",
                root,
                ...args,
            ],
            {
                encoding: "utf8",
                timeout: 30_000,
                maxBuffer: 8 * 1024 * 1024,
                env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
            },
            (error, stdout, stderr) => {
                if (error) reject(new Error(stderr.trim().slice(0, 2000) || "Git command failed"));
                else resolve(stdout);
            },
        );
        child.stdin?.on("error", () => {
            /* execFile reports process failures. */
        });
        child.stdin?.end(input);
    });

export const parseGitChanges = (status: string): GitChange[] => {
    const records = status.split("\0");
    const changes: GitChange[] = [];
    for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (!record) continue;
        const index = record[0] ?? " ";
        const worktree = record[1] ?? " ";
        changes.push({ path: record.slice(3), index, worktree });
        if (/[RC]/.test(index + worktree)) i++;
    }
    return changes;
};

export const gitWorktrees = async (root: string): Promise<Map<string, string>> => {
    const worktrees = new Map<string, string>();
    for (const record of (await git(root, ["worktree", "list", "--porcelain", "-z"])).split(
        "\0\0",
    )) {
        const fields = record.split("\0");
        const branch = fields.find((field) => field.startsWith("branch refs/heads/"));
        const path = fields.find((field) => field.startsWith("worktree "));
        if (branch && path)
            worktrees.set(
                branch.slice("branch refs/heads/".length),
                path.slice("worktree ".length),
            );
    }
    return worktrees;
};

export const gitManifestPath = (root: string, repository: string): string =>
    relative(repository, join(root, manifestFile(root))).replaceAll("\\", "/");

export const hasGitManifest = (root: string, manifest: string, ref?: string): Promise<boolean> =>
    ref === undefined
        ? stat(join(root, manifest)).then(
              (value) => value.isFile(),
              () => false,
          )
        : git(root, ["cat-file", "-t", `${ref}:${manifest}`]).then(
              (value) => value.trim() === "blob",
              () => false,
          );

const branchWorkspaces = async (
    root: string,
    manifest: string,
    branches: string[],
    worktrees: Map<string, string>,
) => {
    // Checked-out branches may have an uncommitted manifest. Query all other trees
    // in one Git process, including HEAD for the new branch command.
    const committed = branches.filter((branch) => !worktrees.has(branch));
    const refs = ["HEAD", ...committed.map((branch) => `refs/heads/${branch}`)];
    const available = new Set<string>();
    // A newline in a directory name cannot be sent through the line-based protocol.
    const present = manifest.includes("\n")
        ? await Promise.all(refs.map((ref) => hasGitManifest(root, manifest, ref)))
        : (
              await git(
                  root,
                  ["cat-file", "--batch-check=%(objecttype)"],
                  refs.map((ref) => `${ref}:${manifest}\n`).join(""),
              )
          )
              .split("\n")
              .map((type) => type === "blob");
    committed.forEach((branch, index) => {
        if (present[index + 1]) available.add(branch);
    });
    await Promise.all(
        [...worktrees].map(async ([branch, path]) => {
            if (await hasGitManifest(path, manifest)) available.add(branch);
        }),
    );
    return {
        manifest,
        unavailable: branches.filter((branch) => !available.has(branch)),
        canCreate: present[0] === true,
    };
};

const text = (value: unknown, limit: number, empty = false): string => {
    if (
        typeof value !== "string" ||
        value.length > limit ||
        value.includes("\0") ||
        (!empty && !value.trim())
    )
        throw new Error("Invalid Git request text");
    return value;
};

export const validateGitOrigin = (value: unknown): GitOrigin => {
    const origin = value as GitOrigin;
    if (
        !origin ||
        typeof origin !== "object" ||
        typeof origin.name !== "string" ||
        !origin.name.trim() ||
        typeof origin.read !== "function" ||
        typeof origin.execute !== "function" ||
        (origin.readFiles !== undefined && typeof origin.readFiles !== "function") ||
        !Array.isArray(origin.capabilities) ||
        origin.capabilities.some(
            (action) =>
                !["fetch", "pull", "push", "createPr", "updatePr", "reviewPr", "mergePr"].includes(
                    action,
                ),
        )
    )
        throw new Error("Git origin requires a name, capabilities, read and execute handlers");
    return origin;
};

/** Serialize UI operations; Git's own locks still arbitrate with other Git clients. */
export const createGitHandler = (documentRoot: string, getOrigin: () => GitOrigin | undefined) => {
    let busy = false;
    // Background work must not make a concurrent status refresh fail.
    let pending: Promise<void> | undefined;
    let lastOrigin = getOrigin();
    let originRevision = 0;
    const snapshot = async (): Promise<{ state: GitState; context: GitContext }> => {
        if (lastOrigin !== getOrigin()) {
            lastOrigin = getOrigin();
            originRevision++;
        }
        const root = (await git(documentRoot, ["rev-parse", "--show-toplevel"])).trim();
        const [
            branch,
            head,
            status,
            branches,
            upstream,
            remote,
            unstaged,
            staged,
            stash,
            mergeHead,
        ] = await Promise.all([
            git(root, ["branch", "--show-current"]).then(
                (s) => s.trim(),
                () => "",
            ),
            git(root, ["rev-parse", "--verify", "HEAD"]).then(
                (s) => s.trim(),
                () => "",
            ),
            git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"]),
            git(root, ["for-each-ref", "--format=%(refname:strip=2)", "refs/heads"]),
            git(root, ["rev-parse", "--abbrev-ref", "@{upstream}"]).then(
                (s) => s.trim(),
                () => "",
            ),
            git(root, ["config", "--get-regexp", "^remote\\.origin\\."]).catch(() => ""),
            git(root, ["diff", "--raw", "--no-abbrev", "--no-renames"]),
            git(root, ["diff", "--cached", "--raw", "--no-abbrev", "--no-renames"]),
            git(root, ["stash", "list", "-1", "--format=%H%x00%gs"]),
            git(root, ["rev-parse", "--verify", "MERGE_HEAD"]).then(
                (s) => s.trim(),
                () => "",
            ),
        ]);
        const changes = parseGitChanges(status);
        const hash = createHash("sha256").update(
            JSON.stringify([
                root,
                branch,
                head,
                status,
                remote,
                unstaged,
                staged,
                stash,
                originRevision,
                mergeHead,
            ]),
        );
        const fingerprint = async (change: GitChange) => {
            const path = join(root, change.path);
            try {
                const stat = await lstat(path);
                // Index object IDs cover staged content; timestamps also cover untracked and binary files.
                return JSON.stringify([change.path, stat.size, stat.mtimeMs, stat.ctimeMs]);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
                return `deleted:${change.path}`;
            }
        };
        // Bound outstanding filesystem work and hash in Git's original order.
        for (let i = 0; i < changes.length; i += 64) {
            const batch = await Promise.all(changes.slice(i, i + 64).map(fingerprint));
            for (const value of batch) hash.update(value);
        }
        const tracking =
            upstream ||
            (branch && head && remote
                ? await git(root, [
                      "show-ref",
                      "--verify",
                      "--quiet",
                      `refs/remotes/origin/${branch}`,
                  ]).then(
                      () => `origin/${branch}`,
                      () => "",
                  )
                : "");
        const counts =
            tracking && head
                ? (
                      await git(root, [
                          "rev-list",
                          "--left-right",
                          "--count",
                          upstream ? "HEAD...@{upstream}" : `HEAD...refs/remotes/origin/${branch}`,
                      ])
                  )
                      .trim()
                      .split(/\s+/)
                : [];
        return {
            context: { root, branch, head },
            state: {
                repo: (() => {
                    const source = readWorkspaceSource(root);
                    return source.protocol === "git"
                        ? (source.repo ?? basename(root))
                        : basename(root);
                })(),
                branch,
                head,
                version: hash.digest("hex"),
                ...(mergeHead ? { mergeHead } : {}),
                branches: branches.trim().split("\n").filter(Boolean),
                changes,
                scopedDiff: true,
                localCapabilities: ["stash", "restoreStash", "diffReport", "checkConflicts"],
                ...(stash
                    ? {
                          stash: {
                              id: stash.split("\0")[0] ?? "",
                              label: stash.split("\0")[1]?.trim() ?? "",
                          },
                      }
                    : {}),
                upstream: tracking,
                ahead: Number(counts[0] ?? 0),
                behind: Number(counts[1] ?? 0),
            },
        };
    };
    return async (
        input: Record<string, unknown> | undefined,
        snapshotReady?: () => void,
    ): Promise<unknown> => {
        if (!input || typeof input.action !== "string") throw new Error("Invalid Git action");
        while (pending) await pending;
        if (busy) throw new Error("A Git operation is running. Reload when it finishes.");
        busy = true;
        let finish = () => {};
        if (
            [
                "read",
                "prFiles",
                "branches",
                "mergeHistory",
                "fetch",
                "commit",
                "autoCommit",
                "push",
                "pull",
                "createPr",
            ].includes(input.action)
        )
            pending = new Promise((resolve) => {
                finish = resolve;
            });
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            busy = false;
            pending = undefined;
            finish();
        };
        try {
            const { state, context } = await snapshot();
            const configuredOrigin = getOrigin();
            const origin = configuredOrigin ?? (await nativeGitOrigin(context.root, git));
            const primary = () => nativeDefaultBranch(context.root, state.branches);
            if (
                !["read", "branches", "commits"].includes(input.action) &&
                input.version !== state.version
            )
                throw new Error("Repository changed. Reload before continuing.");
            // A commit that a push or a pull request may end at: on the open branch.
            const published = async (value: unknown) => {
                if (value === undefined || value === context.head) return undefined;
                if (typeof value !== "string" || !/^[a-f\d]{40,64}$/.test(value))
                    throw new Error("Invalid commit");
                await git(context.root, ["merge-base", "--is-ancestor", value, context.head]);
                return value;
            };
            if (input.action === "commits") {
                if (!context.head) return { commits: [] };
                // The commits that a request into `base` would carry, newest first.
                const base = typeof input.base === "string" ? input.base : "";
                const range = state.branches.includes(base) ? `${base}..HEAD` : "HEAD";
                const log = await git(context.root, [
                    "log",
                    "--max-count=30",
                    "--format=%H%x09%cI%x09%s",
                    range,
                ]);
                return {
                    commits: log
                        .split("\n")
                        .filter(Boolean)
                        .map((line) => {
                            const [oid = "", date = "", ...subject] = line.split("\t");
                            return { oid, date, subject: subject.join("\t") };
                        }),
                };
            }
            if (input.action === "read" || input.action === "branches") {
                const common = await git(context.root, [
                    "rev-parse",
                    "--path-format=absolute",
                    "--git-common-dir",
                ]);
                state.branchSync = {
                    project: createHash("sha256").update(common).digest("hex"),
                    defaultBranch: await primary(),
                    push: origin?.capabilities.includes("push") ?? false,
                    pull: origin?.capabilities.includes("pull") ?? false,
                };
            }
            if (["branches", "trackBranch", "deleteBranch"].includes(input.action)) {
                const [worktrees, refs] = await Promise.all([
                    gitWorktrees(context.root),
                    git(context.root, [
                        "for-each-ref",
                        "--format=%(refname) %(objectname) %(symref)",
                        "refs/heads",
                        "refs/remotes/origin",
                    ]),
                ]);
                const actions: GitBranchActions = {
                    fetch: origin?.capabilities.includes("fetch") ?? false,
                    origin: [],
                    removable: [],
                };
                for (const line of refs.split("\n")) {
                    const [ref, oid, symbolic] = line.split(" ");
                    if (!ref || !oid || symbolic) continue;
                    if (ref.startsWith("refs/heads/")) {
                        const branch = ref.slice("refs/heads/".length);
                        if (branch !== state.branch && !worktrees.has(branch))
                            actions.removable.push({ branch, oid });
                    } else if (ref.startsWith("refs/remotes/origin/")) {
                        const branch = ref.slice("refs/remotes/origin/".length);
                        if (branch !== "HEAD" && !state.branches.includes(branch))
                            actions.origin.push({ branch, oid });
                    }
                }
                state.branchActions = actions;
                if (input.action !== "branches") {
                    const { branch } = selectedBranchTip(actions, input);
                    await git(context.root, [
                        "branch",
                        ...(input.action === "trackBranch"
                            ? ["--track", "--", branch, `refs/remotes/origin/${branch}`]
                            : ["-d", "--", branch]),
                    ]);
                    return { ok: true };
                }
                const manifest = gitManifestPath(documentRoot, context.root);
                state.branchWorkspaces = await branchWorkspaces(
                    context.root,
                    manifest,
                    state.branches,
                    worktrees,
                );
                return state;
            }
            if (input.action === "read") {
                // The provider lookup uses the network and no repository state. Let saves,
                // commits and branch reads continue while it runs.
                release();
                snapshotReady?.();
                if (origin)
                    await readGitOrigin(
                        state,
                        origin,
                        context,
                        input.includePullRequests !== false,
                        input.openPullRequestsOnly === true,
                    );
                return state;
            }
            if (
                state.mergeHead &&
                ["pull", "stash", "restoreStash", "switch", "branch"].includes(input.action)
            )
                throw new Error("Finish the pending merge before continuing.");
            if (["checkConflicts", "mergeHistory", "resolveConflicts"].includes(input.action))
                return await branchConflicts(git, context.root, state, input);
            if (input.action === "diffReport")
                return await gitDiffHtml(
                    documentRoot,
                    context.head,
                    createDocumentVersions(documentRoot, manifestFile(documentRoot), null),
                    input,
                );
            if (input.action === "prFiles" || input.action === "reviewPr") {
                if (getOrigin() !== configuredOrigin)
                    throw new Error("Origin changed. Reload before continuing.");
                if (input.action === "prFiles") {
                    release();
                    snapshotReady?.();
                }
                return await runGitReview(origin, context, input);
            }
            const stashChanges = async () => {
                if (state.stash)
                    throw new Error("Stash is occupied. Restore it before stashing more changes.");
                if (!context.head)
                    throw new Error("Create the first commit before stashing changes.");
                if (!state.changes.length) throw new Error("No changes to stash");
                await git(context.root, [
                    "stash",
                    "push",
                    "--include-untracked",
                    "--message",
                    "dooc",
                ]);
                if (
                    (
                        await git(context.root, [
                            "status",
                            "--porcelain=v1",
                            "--untracked-files=all",
                        ])
                    ).trim()
                )
                    throw new Error(
                        "Some changes could not be stashed. The saved stash has been kept.",
                    );
            };
            if (["diff", "stage", "unstage"].includes(input.action)) {
                const path = text(input.path, 4096);
                const change = state.changes.find((item) => item.path === path);
                if (!change) throw new Error("Changed file not found");
                if (input.action === "diff") {
                    const side = gitDiffSide(input.side);
                    if (change.index === "?") {
                        if (side === "staged") return { diff: "" };
                        const absolute = join(context.root, path);
                        const stat = await lstat(absolute);
                        if (stat.size > 1024 * 1024) return { diff: "File too large to preview" };
                        const data = stat.isSymbolicLink()
                            ? Buffer.from(await readlink(absolute))
                            : await readFile(absolute);
                        return { diff: data.includes(0) ? "Binary file" : data.toString("utf8") };
                    }
                    const args = ["--no-color", "--no-ext-diff", "--no-textconv", "--", path];
                    if (side)
                        return {
                            diff: await git(context.root, [
                                "diff",
                                ...(side === "staged" ? ["--cached"] : []),
                                ...args,
                            ]),
                        };
                    const [staged, working] = await Promise.all([
                        git(context.root, ["diff", "--cached", ...args]),
                        git(context.root, ["diff", ...args]),
                    ]);
                    return { diff: `${staged}${working}` };
                }
                await git(
                    context.root,
                    input.action === "stage"
                        ? ["add", "--", path]
                        : context.head
                          ? ["restore", "--staged", "--", path]
                          : ["rm", "--cached", "--", path],
                );
            } else if (input.action === "stash") {
                await stashChanges();
            } else if (input.action === "restoreStash") {
                if (!state.stash) throw new Error("Stash is empty");
                if (state.changes.length)
                    throw new Error("Commit changes before restoring the stash");
                // Git keeps the stash when restoration conflicts, including staged and untracked files.
                try {
                    await git(context.root, ["stash", "pop", "--index", "stash@{0}"]);
                } catch (error) {
                    throw new Error(
                        `Stash restore failed; the stash has been kept. ${error instanceof Error ? error.message : ""}`,
                    );
                }
            } else if (input.action === "autoCommit") {
                const { path, index } = savedChange(state, await primary(), input);
                const file = join(context.root, path);
                if (
                    !(await lstat(file)).isFile() ||
                    (await readFile(file, "utf8")) !== input.content
                )
                    throw new Error("Repository changed. Reload before continuing.");
                if (index === "?") await git(context.root, ["add", "--intent-to-add", "--", path]);
                await git(
                    context.root,
                    ["commit", "--only", "--file=-", "--", path],
                    `Update ${path}`,
                );
                return { ok: true, head: (await git(context.root, ["rev-parse", "HEAD"])).trim() };
            } else if (input.action === "commit") {
                const message = commitMessage(state, input);
                if (input.all === true) {
                    if (!state.mergeHead && !state.changes.length)
                        throw new Error("No changes to commit");
                    await git(context.root, ["add", "--all"]);
                } else if (
                    !state.mergeHead &&
                    !state.changes.some((change) => ![" ", "?"].includes(change.index))
                )
                    throw new Error("No staged changes");
                // Commit uses the prepared index. Later saves stay in the working tree.
                snapshotReady?.();
                await git(context.root, ["commit", "--file=-"], message);
                return {
                    ok: true,
                    head: await git(context.root, [
                        "rev-parse",
                        context.branch ? `refs/heads/${context.branch}` : "HEAD",
                    ]).then(
                        (value) => value.trim(),
                        () => "",
                    ),
                };
            } else if (input.action === "switch" || input.action === "branch") {
                const branch = text(input.branch, 256);
                if (branch.startsWith("-") || branch.includes("\n"))
                    throw new Error("Invalid branch");
                await git(context.root, ["check-ref-format", `refs/heads/${branch}`]);
                if (input.action === "switch" && !state.branches.includes(branch))
                    throw new Error("Branch not found");
                if (input.action === "switch" && branch === state.branch) return { ok: true };
                const stash = input.action === "switch" && state.changes.length > 0;
                if (stash) {
                    if (input.stash !== true)
                        throw new Error("Commit changes or stash them before switching branches");
                    await stashChanges();
                }
                try {
                    await git(
                        context.root,
                        input.action === "branch"
                            ? ["switch", "-c", branch]
                            : ["switch", "--no-guess", branch],
                    );
                } catch (error) {
                    if (!stash) throw error;
                    throw new Error(
                        `Branch switch failed; your changes remain in the stash. ${error instanceof Error ? error.message : ""}`,
                    );
                }
            } else {
                if (!origin?.capabilities.includes(input.action as GitOriginAction["action"]))
                    throw new Error("Origin operation is not available");
                let request: GitOriginAction;
                if (
                    input.action === "fetch" ||
                    input.action === "pull" ||
                    input.action === "push"
                ) {
                    if (input.action !== "fetch" && (!context.branch || !context.head))
                        throw new Error("A committed branch is required");
                    if (input.action === "pull" && state.changes.length)
                        throw new Error("Commit changes before pulling");
                    if (input.action === "push") {
                        const commit = await published(input.commit);
                        request = { action: "push", ...(commit ? { commit } : {}) };
                    } else request = { action: input.action };
                } else if (input.action === "createPr") {
                    if (!context.branch || !context.head)
                        throw new Error("A committed branch is required");
                    if (typeof input.draft !== "boolean") throw new Error("Invalid draft setting");
                    const commit = await published(input.commit);
                    request = {
                        action: "createPr",
                        title: text(input.title, 256),
                        body: text(input.body, 65_536, true),
                        base: text(input.base, 256),
                        draft: input.draft,
                        ...(commit ? { commit } : {}),
                    };
                } else if (input.action === "updatePr" || input.action === "mergePr") {
                    if (!Number.isSafeInteger(input.number) || Number(input.number) < 1)
                        throw new Error("Invalid pull request number");
                    const { pullRequests, mergeMethods } = await origin.read(context, true);
                    const previous = pullRequests.find((pr) => pr.number === input.number);
                    if (!previous || JSON.stringify(previous) !== input.revision)
                        throw new Error("Pull request changed. Reload before continuing.");
                    if (input.action === "updatePr") {
                        request = {
                            action: "updatePr",
                            number: previous.number,
                            previous,
                            title: text(input.title, 256),
                            body: text(input.body, 65_536, true),
                        };
                    } else {
                        if (previous.draft) throw new Error("Draft pull requests cannot be merged");
                        if (previous.state && previous.state !== "open")
                            throw new Error("This pull request is closed");
                        request = {
                            action: "mergePr",
                            number: previous.number,
                            previous,
                            method: gitMergeMethod(input.method, mergeMethods),
                        };
                    }
                } else throw new Error("Invalid Git action");
                if (getOrigin() !== configuredOrigin)
                    throw new Error("Origin changed. Reload before continuing.");
                await origin.execute(context, request);
            }
            return { ok: true };
        } finally {
            release();
        }
    };
};
