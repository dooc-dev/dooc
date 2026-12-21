import type {
    GitContext,
    GitOrigin,
    GitOriginAction,
    GitOriginState,
    GitPullRequest,
    GitReviewTarget,
} from "./git-types.js";
import { gitMergeMethods } from "./git-types.js";

export const githubRepository = (url: string): string | undefined =>
    /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1];

type PullRequest = {
    number: number;
    node_id?: string;
    title: string;
    body: string | null;
    html_url: string;
    draft: boolean;
    state: string;
    merged_at: string | null;
    changed_files?: number;
    mergeable_state?: string;
    head: { ref: string; sha: string; label?: string; repo?: { id: number } | null };
    base: { ref: string; sha?: string; repo?: { id: number } };
};
const pullRequest = (pr: PullRequest): GitPullRequest => ({
    number: pr.number,
    title: pr.title,
    body: pr.body ?? "",
    url: pr.html_url,
    head: pr.head.ref,
    ...(pr.head.repo === null ||
    (pr.head.repo && pr.base.repo && pr.head.repo.id !== pr.base.repo.id)
        ? { forkHead: pr.head.label || `?:${pr.head.ref}` }
        : {}),
    headCommit: pr.head.sha,
    base: pr.base.ref,
    ...(pr.base.sha ? { baseCommit: pr.base.sha } : {}),
    draft: pr.draft,
    status: [
        pr.merged_at ? "Merged" : pr.state === "closed" ? "Closed" : "Open",
        pr.mergeable_state,
    ]
        .filter(Boolean)
        .join(" · "),
    state: pr.merged_at ? "merged" : pr.state === "closed" ? "closed" : "open",
});

export const createGithubOrigin = (
    repository: string,
    request: <T>(path: string, method?: string, body?: unknown) => Promise<T>,
    sync: (
        action: "fetch" | "pull" | "push",
        context: GitContext,
        commit?: string,
    ) => Promise<void>,
    authenticated = false,
): GitOrigin => {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("Invalid GitHub repository");
    const prefix = `repos/${repository}`;
    const reviewed = async (target: GitReviewTarget) => {
        const pr = await request<PullRequest>(`${prefix}/pulls/${target.number}`);
        if (
            pr.head.sha !== target.headCommit ||
            pr.base.ref !== target.base ||
            (target.baseCommit && pr.base.sha !== target.baseCommit)
        )
            throw new Error("Pull request changed. Reload before continuing.");
        return pr;
    };
    return {
        name: "GitHub",
        capabilities: ["fetch", "pull", "push", "createPr", "updatePr", "reviewPr", "mergePr"],
        async read(_context, openOnly = false): Promise<GitOriginState> {
            const info = await request<{
                html_url: string;
                default_branch: string;
                allow_merge_commit?: boolean;
                allow_squash_merge?: boolean;
                allow_rebase_merge?: boolean;
            }>(prefix);
            const allowed = {
                merge: info.allow_merge_commit,
                squash: info.allow_squash_merge,
                rebase: info.allow_rebase_merge,
            };
            const pullRequests: GitPullRequest[] = [];
            for (let page = 1; ; page++) {
                const items = await request<PullRequest[]>(
                    `${prefix}/pulls?state=${openOnly ? "open" : "all"}&sort=updated&direction=desc&per_page=100&page=${page}`,
                );
                const rows = items.map(pullRequest);
                const ids = items.flatMap((pr) =>
                    pr.state === "open" && pr.node_id ? [pr.node_id] : [],
                );
                if (authenticated && ids.length) {
                    // GitHub exposes the aggregate review decision only through GraphQL.
                    type Decision = { number: number; reviewDecision: string | null };
                    const result = await request<{ data?: { nodes?: (Decision | null)[] } }>(
                        "graphql",
                        "POST",
                        {
                            query: "query($ids: [ID!]!) { nodes(ids: $ids) { ... on PullRequest { number reviewDecision } } }",
                            variables: { ids },
                        },
                    ).catch(() => undefined);
                    const decisions = new Map(
                        result?.data?.nodes?.flatMap((item) =>
                            item ? [[item.number, item.reviewDecision] as const] : [],
                        ),
                    );
                    for (const row of rows) {
                        if (row.state !== "open") continue;
                        const decision = decisions.has(row.number)
                            ? decisions.get(row.number)
                            : "REVIEW_UNAVAILABLE";
                        if (decision) row.status += ` · ${decision}`;
                    }
                }
                pullRequests.push(...rows);
                if (items.length < 100) break;
            }
            return {
                url: info.html_url,
                defaultBranch: info.default_branch,
                pullRequests,
                mergeMethods: gitMergeMethods.filter((method) => allowed[method] !== false),
            };
        },
        async readFiles(_context, target, page) {
            const size = 20;
            if (page > 3000 / size) throw new Error("GitHub's pull request file limit was reached");
            const items = await request<
                {
                    filename: string;
                    previous_filename?: string;
                    additions: number;
                    deletions: number;
                    patch?: string;
                }[]
            >(`${prefix}/pulls/${target.number}/files?per_page=${size}&page=${page}`);
            // The files endpoint tracks the live PR. Check its revisions before showing this page.
            const pr = await reviewed(target);
            const more =
                pr.changed_files === undefined
                    ? items.length === size
                    : pr.changed_files > page * size;
            return {
                files: items.map((file) => ({
                    path: file.filename,
                    previousPath: file.previous_filename,
                    additions: file.additions,
                    deletions: file.deletions,
                    patch: file.patch?.slice(0, 100_001),
                })),
                ...(more && page * size < 3000 ? { nextPage: page + 1 } : {}),
                ...(more && page * size === 3000 ? { limited: true } : {}),
            };
        },
        async execute(context, input: GitOriginAction) {
            if (input.action === "fetch" || input.action === "pull")
                return sync(input.action, context);
            if (input.action === "push") return sync("push", context, input.commit);
            if (input.action === "createPr") {
                const remote = await request<{ object: { sha: string } }>(
                    `${prefix}/git/ref/heads/${encodeURIComponent(context.branch)}`,
                );
                if (remote.object.sha !== (input.commit ?? context.head))
                    throw new Error("Push this branch before creating a pull request");
                await request(`${prefix}/pulls`, "POST", {
                    title: input.title,
                    body: input.body,
                    head: context.branch,
                    base: input.base,
                    draft: input.draft,
                });
                return;
            }
            if (input.action === "reviewPr") {
                const pr = await reviewed(input);
                if (pr.state !== "open") throw new Error("This pull request is closed");
                await request(`${prefix}/pulls/${input.number}/reviews`, "POST", {
                    commit_id: input.headCommit,
                    event: input.event,
                    body: input.body,
                });
                return;
            }
            if (input.action !== "updatePr" && input.action !== "mergePr")
                throw new Error("Unsupported pull request operation");
            const current = pullRequest(await reviewed(input.previous));
            if (
                current.title !== input.previous.title ||
                current.body !== input.previous.body ||
                current.state !== "open"
            )
                throw new Error("Pull request changed. Reload before continuing.");
            if (input.action === "updatePr")
                await request(`${prefix}/pulls/${input.number}`, "PATCH", {
                    title: input.title,
                    body: input.body,
                });
            else {
                if (current.draft) throw new Error("Draft pull requests cannot be merged");
                const result = await request<{ merged: boolean; message: string }>(
                    `${prefix}/pulls/${input.number}/merge`,
                    "PUT",
                    { sha: current.headCommit, merge_method: input.method },
                );
                if (!result.merged)
                    throw new Error(result.message || "Pull request could not be merged");
                // A failed refresh must not report the completed PR as a failed merge.
                if (current.base === context.branch) await sync("fetch", context).catch(() => {});
            }
        },
    };
};

export const githubFetch =
    (token: () => string | undefined) =>
    async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
        if (
            !(path === "graphql" && method === "POST") &&
            (!path.startsWith("repos/") || path.includes(".."))
        )
            throw new Error("Invalid GitHub API path");
        const secret = token();
        const response = await fetch(`https://api.github.com/${path}`, {
            method,
            credentials: "omit",
            redirect: "error",
            referrerPolicy: "no-referrer",
            signal: AbortSignal.timeout(30000),
            headers: {
                accept: "application/vnd.github+json",
                ...(secret ? { authorization: `Bearer ${secret}` } : {}),
                ...(body === undefined ? {} : { "content-type": "application/json" }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const result = await response.json();
        if (!response.ok)
            throw new Error(
                typeof result.message === "string"
                    ? result.message
                    : `GitHub request failed (${response.status})`,
            );
        return result as T;
    };
