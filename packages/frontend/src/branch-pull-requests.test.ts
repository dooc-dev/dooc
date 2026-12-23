import { afterEach, expect, it, vi } from "vitest";
import { pageWorkspace } from "../../workspace/src/client.js";
import { registerWorkspace, workspaceConnection } from "../../workspace/src/connection.js";
import type { GitPullRequest, GitState } from "../../workspace/src/git-types.js";
import {
    forgetPullRequests,
    preparePullRequest,
    readProviderReview,
    readPullRequests,
    requestPullRequest,
    requestsInto,
    reviewRequest,
} from "./branch-pull-requests.js";

vi.mock("../../workspace/src/client.js", () => ({ pageWorkspace: vi.fn() }));
vi.mock("./i18n.js", () => ({ t: (key: string) => key }));
afterEach(() => {
    globalThis.__doocConnections = undefined;
    vi.clearAllMocks();
    forgetPullRequests();
});

const project = { project: "repo", defaultBranch: "main", branch: "topic", pull: true, push: true };
const pr = (overrides: Partial<GitPullRequest> = {}): GitPullRequest => ({
    number: 7,
    title: "Topic",
    body: "",
    url: "https://example.invalid/7",
    head: "topic",
    base: "main",
    headCommit: "tip",
    draft: false,
    status: "Open",
    state: "open",
    ...overrides,
});
const connect = (pullRequests: GitPullRequest[], overrides: Partial<GitState> = {}) => {
    let version = 0;
    const state = (): GitState => ({
        branchSync: project,
        repo: "repo",
        head: "old",
        version: `v${version}`,
        branch: "topic",
        branches: ["topic", "main"],
        changes: [],
        upstream: "",
        ahead: 0,
        behind: 0,
        origin: {
            url: "",
            defaultBranch: "main",
            name: "GitHub",
            capabilities: ["push", "createPr"],
            pullRequests,
        },
        ...overrides,
    });
    const request = vi.fn(async (_op: string, input: Record<string, unknown>) => {
        if (input.action === "read" || input.action === "branches") return state();
        version++;
        if (input.action === "commit") overrides.changes = [];
        return { ok: true };
    });
    vi.mocked(pageWorkspace).mockReturnValue({ request, on: vi.fn(), opened: vi.fn() } as never);
    return request;
};
const actions = (request: ReturnType<typeof connect>) =>
    request.mock.calls
        .map(([, input]) => input)
        .filter(({ action }) => action !== "read" && action !== "branches");

it("opens only the selected request into the host's current branch without writing", async () => {
    const target = { ...project, branch: "release/v2" };
    const selected = pr({ number: 8, base: target.branch });
    const request = connect([pr(), selected, pr({ ...selected, number: 9, state: "closed" })], {
        branch: target.branch,
    });
    expect(await reviewRequest("id", target, 8)).toEqual(selected);
    for (const number of [7, 9, 10])
        await expect(reviewRequest("id", target, number)).rejects.toThrow("Repository changed");
    expect(actions(request)).toEqual([]);
});

it("commits pending work, pushes and opens one request per branch pair", async () => {
    const request = connect([pr({ base: "release" }), pr({ forkHead: "fork:topic", number: 8 })], {
        changes: [{ path: "a.md", index: " ", worktree: "M" }],
    });
    const committed = vi.fn();
    expect(await requestPullRequest("id", project, "main", undefined, committed)).toEqual({});
    expect(committed).toHaveBeenCalledWith("id");
    expect(actions(request)).toEqual([
        { action: "commit", version: "v0", all: true },
        { action: "push", version: "v1" },
        { action: "createPr", version: "v2", title: "topic", body: "", base: "main", draft: false },
    ]);
    const existing = connect([pr()]);
    expect(await requestPullRequest("id", project, "main", undefined, committed)).toEqual({
        number: 7,
    });
    expect(committed).toHaveBeenCalledOnce();
    expect(actions(existing)).toEqual([{ action: "push", version: "v0" }]);
});

it("refuses a request before changing the repository", async () => {
    for (const [overrides, error] of [
        [{ origin: undefined }, "no pull request provider"],
        [{ mergeHead: "pending" }, "pending merge"],
        [{ branch: "other" }, "Repository changed"],
        [{ head: "" }, "Create a commit"],
    ] as const) {
        const request = connect([], overrides);
        await expect(requestPullRequest("id", project, "main")).rejects.toThrow(error);
        expect(actions(request)).toEqual([]);
    }
});

it("counts open requests by base and shares one provider read per repository", async () => {
    const request = connect([pr(), pr({ number: 8, state: "closed" }), pr({ base: "release" })]);
    const found = await readPullRequests("id", "repo");
    expect(await readPullRequests("other", "repo")).toBe(found);
    expect(request).toHaveBeenCalledOnce();
    expect(found).toMatchObject({ provider: "GitHub", canCreate: true });
    expect(requestsInto(found, "main").map(({ number }) => number)).toEqual([7]);
    expect(requestsInto(found, undefined)).toEqual([]);
    forgetPullRequests("repo");
    connect([], { originError: "offline" });
    expect(await readPullRequests("id", "repo")).toBeUndefined();
    // Without a provider the answer is known, so a direct merge can be offered.
    forgetPullRequests("repo");
    connect([], { origin: undefined });
    expect(await readPullRequests("id", "repo")).toMatchObject({ canCreate: false, requests: [] });
});

it("tracks the requested head only at the requested commit", async () => {
    const tip = { branch: "topic", oid: "tip" };
    const base = { branch: "main", branches: ["main"] };
    const request = connect([], {
        ...base,
        branchActions: { fetch: true, origin: [tip], removable: [] },
    });
    await preparePullRequest("id", pr(), "GitHub");
    expect(actions(request)).toEqual([{ action: "trackBranch", version: "v0", ...tip }]);
    const stale = connect([], {
        ...base,
        branchActions: { fetch: true, origin: [{ branch: "topic", oid: "old" }], removable: [] },
    });
    await expect(preparePullRequest("id", pr(), "GitHub")).rejects.toThrow("not found on origin");
    expect(actions(stale)).toEqual([{ action: "fetch", version: "v0" }]);
    const local = connect([], {
        branch: "main",
        branchActions: { fetch: true, origin: [], removable: [{ branch: "topic", oid: "old" }] },
    });
    await expect(preparePullRequest("id", pr(), "GitHub")).rejects.toThrow("differs from");
    await expect(
        preparePullRequest("id", pr({ forkHead: "fork:topic" }), "GitHub"),
    ).rejects.toThrow("forks");
    expect(actions(local)).toEqual([]);
});

it("reads provider patches against the current revision of the selected request", async () => {
    const current = pr({ baseCommit: "base", headCommit: "updated" });
    const request = connect([pr({ number: 6 }), current], { branch: "main" });
    const review = await readProviderReview("id", pr());
    expect(review.pr).toEqual(current);
    await review.read(2);
    expect(actions(request)).toEqual([
        {
            action: "prFiles",
            version: "v0",
            number: 7,
            base: "main",
            baseCommit: "base",
            headCommit: "updated",
            page: 2,
        },
    ]);
});

it("rejects missing, closed or retargeted requests before reading their files", async () => {
    for (const found of [
        [],
        [pr({ state: "merged" })],
        [pr({ state: "closed" })],
        [pr({ head: "another" })],
        [pr({ base: "release" })],
        [pr({ forkHead: "fork:topic" })],
    ]) {
        const request = connect(found, { branch: "main" });
        await expect(readProviderReview("id", pr())).rejects.toThrow("Repository changed");
        expect(actions(request)).toEqual([]);
    }
    connect([pr()], { branch: "other" });
    await expect(readProviderReview("id", pr())).rejects.toThrow("Repository changed");
    connect([], { branch: "main", originError: "Offline" });
    await expect(readProviderReview("id", pr())).rejects.toThrow("Offline");
});

it("binds the injected merge to the reviewed workspace and checks revoked methods", async () => {
    const pullRequest = pr({ baseCommit: "base" });
    const request = connect([pullRequest], { branch: "main" });
    const merge = vi.fn(async () => {});
    const methods = ["queue"];
    registerWorkspace({
        id: "id",
        label: "main",
        client: pageWorkspace("id"),
        fetch,
        pullRequestMerge: { methods, merge },
    });
    const { provider } = await readProviderReview("id", pullRequest);
    if (!provider) throw new Error("Missing merge provider");
    const input = { pullRequest, method: "queue", skip: [], resolutions: [] };
    await expect(provider.merge({ ...input, skip: ["guide.md"] })).rejects.toThrow(
        "Invalid merge resolution",
    );
    await expect(provider.merge({ ...input, pullRequest: pr({ draft: true }) })).rejects.toThrow(
        "Pull request changed",
    );
    await provider.merge(input);
    expect(merge).toHaveBeenCalledWith(input);
    methods.length = 0;
    await expect(provider.merge(input)).rejects.toThrow("Invalid merge method");
    expect((await readProviderReview("id", pullRequest)).provider?.methods).toEqual([]);
    delete workspaceConnection("id")?.pullRequestMerge;
    await expect(provider.merge(input)).rejects.toThrow("Repository changed");
    expect(merge).toHaveBeenCalledTimes(1);
    expect(actions(request)).toEqual([]);
});

it("passes only the confirmed revision and allowed method to a standard origin", async () => {
    const pullRequest = pr({ baseCommit: "base" });
    const request = connect([pullRequest], {
        branch: "main",
        localCapabilities: ["checkConflicts"],
        origin: {
            name: "Origin",
            url: "",
            defaultBranch: "main",
            capabilities: ["push", "mergePr"],
            mergeMethods: ["squash"],
            pullRequests: [pullRequest],
        },
    });
    const { provider } = await readProviderReview("id", pullRequest);
    if (!provider) throw new Error("Missing merge provider");
    const input = { pullRequest, method: "squash", skip: [], resolutions: [] };
    await expect(provider.merge({ ...input, method: "rebase" })).rejects.toThrow(
        "Invalid merge method",
    );
    await expect(
        provider.merge({ ...input, resolutions: [{ path: "guide.md", text: "change" }] }),
    ).rejects.toThrow("Invalid merge resolution");
    await provider.merge(input);
    expect(actions(request)).toEqual([
        {
            action: "mergePr",
            number: 7,
            version: "v0",
            method: "squash",
            revision: JSON.stringify(pullRequest),
        },
    ]);
});
