import { expect, it, vi } from "vitest";
import { createRemoteGit, type RemoteCheckout, type RemoteSession } from "./remote-git.js";

function worktree() {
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
                changes: [{ path: "page.md", index: " ", worktree: "M" }],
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
    ).rejects.toThrow("Git panel");
    expect(remote).not.toHaveBeenCalled();
    expect(session.openReview).not.toHaveBeenCalled();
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
