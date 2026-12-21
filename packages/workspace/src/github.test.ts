import { expect, it, vi } from "vitest";
import { createGithubOrigin, githubRepository } from "./github.js";

const fixture = {
    number: 7,
    title: "Feature",
    body: "Description",
    html_url: "https://github.com/owner/repo/pull/7",
    draft: false,
    state: "open",
    merged_at: null,
    head: { ref: "feature", sha: "abc" },
    base: { ref: "main" },
};
const context = { root: "/repo", branch: "feature", head: "abc" };
it("offers only the merge methods enabled by the repository", async () => {
    const request = vi.fn(async (path: string) =>
        path.includes("/pulls?")
            ? [fixture]
            : {
                  html_url: "",
                  default_branch: "main",
                  allow_merge_commit: false,
                  allow_rebase_merge: false,
              },
    );
    const origin = createGithubOrigin("owner/repo", request as never, vi.fn());
    expect((await origin.read(context, true)).mergeMethods).toEqual(["squash"]);
});
it("qualifies a fork branch with the same name as a branch in the origin repository", async () => {
    const base = { ...fixture.base, repo: { id: 1 } };
    const head = { ...fixture.head, label: "contributor:feature", repo: { id: 2 } };
    const request = vi.fn(async (path: string) =>
        path.includes("/pulls?")
            ? [
                  { ...fixture, base, head },
                  { ...fixture, base, head: { ...head, repo: base.repo } },
                  { ...fixture, base, head: { ...head, repo: null } },
              ]
            : { html_url: "", default_branch: "main" },
    );
    const origin = createGithubOrigin("owner/repo", request as never, vi.fn());
    const { pullRequests } = await origin.read(context, true);
    expect(pullRequests.map((pr) => pr.forkHead)).toEqual([
        "contributor:feature",
        undefined,
        "contributor:feature",
    ]);
});
it("includes closed and merged pull requests across all result pages", async () => {
    const request = vi.fn(async (path: string) =>
        path === "repos/owner/repo"
            ? { html_url: "https://github.com/owner/repo", default_branch: "main" }
            : path.endsWith("page=1")
              ? Array.from({ length: 100 }, (_, i) => ({ ...fixture, number: i + 1 }))
              : [{ ...fixture, number: 101, state: "closed", merged_at: "2026-01-01" }],
    );
    const origin = createGithubOrigin("owner/repo", request as never, vi.fn());
    const state = await origin.read(context);
    expect(state.pullRequests).toHaveLength(101);
    expect(state.pullRequests.at(-1)?.state).toBe("merged");
    expect(request).toHaveBeenLastCalledWith(
        expect.stringContaining("state=all&sort=updated&direction=desc&per_page=100&page=2"),
    );
    expect(githubRepository("https://github.com/owner/repo.git")).toBe("owner/repo");
    expect(githubRepository("https://token@github.com/owner/repo.git")).toBeUndefined();
});
it("requires a pushed head to create a PR and pins the reviewed head when merging", async () => {
    const request = vi.fn(async (path: string, method?: string) =>
        path.endsWith("git/ref/heads/feature")
            ? { object: { sha: "old" } }
            : path.endsWith("/merge")
              ? { merged: true }
              : method
                ? {}
                : fixture,
    );
    const sync = vi.fn().mockRejectedValue(new Error("Offline"));
    const origin = createGithubOrigin("owner/repo", request as never, sync);
    await expect(
        origin.execute(context, {
            action: "createPr",
            title: "New",
            body: "",
            base: "main",
            draft: true,
        }),
    ).rejects.toThrow("Push this branch");
    const previous = {
        number: 7,
        title: "Feature",
        body: "Description",
        url: fixture.html_url,
        head: "feature",
        base: "main",
        headCommit: "abc",
        draft: false,
        status: "Open",
        state: "open" as const,
    };
    const target = { ...context, branch: "main" };
    await origin.execute(target, { action: "mergePr", number: 7, method: "squash", previous });
    expect(sync).toHaveBeenCalledWith("fetch", target);
    expect(request).toHaveBeenLastCalledWith("repos/owner/repo/pulls/7/merge", "PUT", {
        sha: "abc",
        merge_method: "squash",
    });
    await expect(
        origin.execute(context, {
            action: "updatePr",
            number: 7,
            title: "Updated",
            body: "",
            previous: { ...previous, headCommit: "changed" },
        }),
    ).rejects.toThrow("Pull request changed");
});

it("loads the open queue with GitHub's review decisions and keeps PRs readable on a review lookup failure", async () => {
    const request = vi.fn(async (path: string) => {
        if (path === "graphql")
            return { data: { nodes: [{ number: fixture.number, reviewDecision: "APPROVED" }] } };
        if (path.includes("/pulls?")) return [{ ...fixture, node_id: "PR_7" }];
        return { html_url: "https://github.com/owner/repo", default_branch: "main" };
    });
    const origin = createGithubOrigin("owner/repo", request as never, vi.fn(), true);
    expect((await origin.read(context, true)).pullRequests[0]?.status).toBe("Open · APPROVED");
    expect(request).toHaveBeenCalledWith(expect.stringContaining("/pulls?state=open&"));
    expect(request).toHaveBeenCalledWith("graphql", "POST", {
        query: expect.stringContaining("reviewDecision"),
        variables: { ids: ["PR_7"] },
    });
    request.mockImplementation(async (path) => {
        if (path === "graphql") throw new Error("Review data unavailable");
        if (path.includes("/pulls?")) return [{ ...fixture, node_id: "PR_7" }];
        return { html_url: "", default_branch: "main" };
    });
    expect((await origin.read(context, true)).pullRequests[0]?.status).toContain(
        "REVIEW_UNAVAILABLE",
    );
});

it("reads one page of patches and submits feedback only for the reviewed head and base", async () => {
    const pr = { ...fixture, base: { ref: "main", sha: "base" }, changed_files: 21 };
    const request = vi.fn(async (path: string) =>
        path.includes("/files?")
            ? [
                  {
                      filename: "guide.md",
                      additions: 1,
                      deletions: 1,
                      patch: "@@ -1 +1 @@\n-old\n+new",
                  },
              ]
            : pr,
    );
    const origin = createGithubOrigin("owner/repo", request as never, vi.fn());
    const target = { number: 7, headCommit: "abc", base: "main", baseCommit: "base" };
    const review = {
        action: "reviewPr",
        ...target,
        event: "REQUEST_CHANGES",
        body: "Clarify the example.",
    } as const;
    expect(await origin.readFiles?.(context, target, 1)).toMatchObject({
        files: [{ path: "guide.md", patch: expect.stringContaining("+new") }],
        nextPage: 2,
    });
    expect(request).toHaveBeenCalledWith("repos/owner/repo/pulls/7/files?per_page=20&page=1");
    await origin.execute(context, review);
    expect(request).toHaveBeenLastCalledWith("repos/owner/repo/pulls/7/reviews", "POST", {
        commit_id: "abc",
        event: "REQUEST_CHANGES",
        body: "Clarify the example.",
    });
    pr.base.sha = "updated-base";
    await expect(origin.readFiles?.(context, target, 1)).rejects.toThrow("Pull request changed");
    await expect(origin.execute(context, review)).rejects.toThrow("Pull request changed");
    expect(request.mock.calls.filter(([path]) => path.endsWith("/reviews"))).toHaveLength(1);
});
