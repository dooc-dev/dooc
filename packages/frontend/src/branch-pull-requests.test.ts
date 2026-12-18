import { afterEach, expect, it, vi } from "vitest";
import { pageWorkspace } from "../../workspace/src/client.js";
import type { GitPullRequest, GitState } from "../../workspace/src/git-types.js";
import {
    forgetPullRequests,
    preparePullRequest,
    readPullRequests,
    requestPullRequest,
    requestsInto,
} from "./branch-pull-requests.js";

vi.mock("../../workspace/src/client.js", () => ({ pageWorkspace: vi.fn() }));
vi.mock("./i18n.js", () => ({ t: (key: string) => key }));
afterEach(() => {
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
