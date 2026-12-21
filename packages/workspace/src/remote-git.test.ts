import { expect, it, vi } from "vitest";
import { createRemoteGit, type RemoteCheckout, type RemoteSession } from "./remote-git.js";

function worktree(clean = false) {
    const checkout: RemoteCheckout = {
        branch: "topic",
        defaultBranch: "main",
        head: "tip",
        branches: ["topic"],
        files: { "page.md": "base" },
        metadata: {},
    };
    const requests: Record<string, unknown>[] = [];
    const worker = {
        async request<T>(op: string, args?: Record<string, unknown>) {
            if (op === "snapshot")
                return new Map([["page.md", new TextEncoder().encode("edit")]]) as T;
            if (op === "git-metadata") return { HEAD: "local" } as T;
            if (args) requests.push(args);
            if (args?.action === "commit") return { head: "local" } as T;
            return {
                version: "current",
                changes: clean ? [] : [{ path: "page.md", index: " ", worktree: "M" }],
            } as T;
        },
    };
    const remote = vi.fn(async () => ({ pullRequests: [{ number: 7 }] }));
    const send = vi.fn(async () => ({ ...checkout, head: "published" }));
    const session: RemoteSession<RemoteCheckout, Record<string, string>> = {
        checkout,
        request: send,
        remote: async <T>() => (await remote()) as T,
    };
    const git = createRemoteGit(worker, session, {
        encode: (bytes) => new TextDecoder().decode(bytes),
        validate: () => {},
        changes: async (next) => next,
        apply: async (_base, delta) => delta,
    });
    return { git, send, session, requests, remote };
}

it("loads open requests for the header and leaves ordinary reads local", async () => {
    const { git, remote } = worktree();
    await git({ action: "read" });
    expect(remote).not.toHaveBeenCalled();
    await expect(git({ action: "read", openPullRequestsOnly: true })).resolves.toMatchObject({
        origin: { pullRequests: [{ number: 7 }] },
        openPullRequestsOnly: true,
    });
    expect(remote).toHaveBeenCalledTimes(1);
});

it("never opens the host PR viewer for a legacy branch comparison", async () => {
    const { git, session, remote } = worktree();
    session.openReview = vi.fn();
    await expect(
        git({
            action: "checkConflicts",
            compare: true,
            branch: "feature",
            target: "topic",
            version: "current",
        }),
    ).rejects.toThrow("Unsupported Git operation");
    expect(remote).not.toHaveBeenCalled();
    expect(session.openReview).not.toHaveBeenCalled();
});

it("refreshes remote tips after a confirmed merge while keeping the current worktree", async () => {
    const { git, session, send, requests } = worktree();
    const action = { action: "mergePr", number: 7, revision: "reviewed", method: "squash" };
    const calls: Record<string, unknown>[] = [];
    session.remote = async <T>(input: Record<string, unknown>) => {
        calls.push(input);
        if (input.action === "fetch")
            return {
                head: "merged",
                branches: ["topic"],
                origin: [{ branch: "topic", oid: "merged" }],
            } as T;
        return { ok: true } as T;
    };
    await git(action);
    expect(calls).toEqual([
        { ...action, branch: "topic", head: "tip" },
        { action: "fetch", branch: "topic", head: "tip" },
    ]);
    expect(send).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
    await expect(git({ action: "branches" })).resolves.toMatchObject({
        head: "tip",
        branchSync: { remoteChanged: true },
    });
});

it("installs the merged files and Git metadata together on a clean post-merge pull", async () => {
    const { git, session, send, requests } = worktree(true);
    const refs = {
        head: "merged",
        branches: ["topic"],
        origin: [{ branch: "topic", oid: "merged" }],
    };
    const files = { "page.md": "new text" };
    const metadata = { HEAD: "merged" };
    session.remote = async <T>(input: Record<string, unknown>) =>
        (input.action === "fetch" ? refs : { ok: true }) as T;
    session.beforePull = vi.fn(async () => {});
    send.mockResolvedValue({ ...session.checkout, ...refs, files, metadata });
    await git({ action: "mergePr", number: 7, revision: "reviewed", method: "merge" });
    const state = await git<{ version: string }>({ action: "branches" });
    expect(state).toMatchObject({ upstream: "origin/topic", branchSync: { pull: true } });
    await git({ action: "pull", version: state.version });
    expect(send).toHaveBeenCalledWith({ action: "pull", branch: "topic", head: "tip" });
    expect(session.beforePull).toHaveBeenCalledOnce();
    expect(requests.at(-1)).toEqual({ files, metadata });
    await expect(git({ action: "branches" })).resolves.toMatchObject({
        head: "merged",
        branchSync: { remoteChanged: false },
    });
});

it("reports a completed merge even if the subsequent fetch is offline", async () => {
    const { git, session } = worktree();
    session.remote = async <T>(input: Record<string, unknown>) => {
        if (input.action === "fetch") throw new Error("Offline");
        return { ok: true } as T;
    };
    await expect(git({ action: "mergePr" })).resolves.toEqual({ ok: true });
});

it("keeps a commit local and retries a rejected push against the same origin head", async () => {
    const { git, send, session, requests } = worktree();
    await git({ action: "commit", all: true, version: "current", message: "Edit" });
    expect(requests).toContainEqual({
        action: "commit",
        all: true,
        version: "current",
        message: "Edit",
    });
    expect(send).not.toHaveBeenCalled();
    send.mockRejectedValueOnce(new Error("offline"));
    await expect(git({ action: "push", version: "current" })).rejects.toThrow("offline");
    expect(session.outgoing?.head).toBe("local");
    await git({ action: "push", version: "current" });
    expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
            action: "push",
            branch: "topic",
            head: "tip",
            files: { "page.md": "edit" },
        }),
    );
    expect(session.outgoing).toBeUndefined();
    expect(session.checkout.head).toBe("published");
});
