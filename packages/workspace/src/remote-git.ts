// Snapshot remotes keep the Git index in the browser and authorize publication on the host.
// The adapter supplies storage and the origin transport, never editor controls or credentials.
type Files = Record<string, string>;
type WorkerClient = { request<T>(op: string, args?: Record<string, unknown>): Promise<T> };
export type RemoteRefs = {
    branches: string[];
    defaultBranch?: string;
    origin?: { branch: string; oid: string }[];
};
export type RemoteCheckout = RemoteRefs & {
    branch: string;
    head: string;
    files: Files;
    metadata: Files;
    provider?: string;
    pendingBranch?: boolean;
    reviewOpen?: boolean;
};
export type PendingPush<Delta> = {
    base: string;
    defaultBranch: string;
    head: string;
    files: Files;
    metadata: Files;
    commits: { message: string; undo: Delta }[];
};
export type PublishRequest = {
    action: "push";
    branch: string;
    head: string;
    defaultBranch: string;
    message: string;
    files: Files;
    automatic: boolean;
    from?: string;
};
export interface RemoteSession<Checkout extends RemoteCheckout, Delta> {
    checkout: Checkout;
    project?: string;
    personalBranch?: string;
    outgoing?: PendingPush<Delta>;
    staged?: boolean;
    request(
        input: PublishRequest | { action: "pull"; branch: string; head: string },
    ): Promise<Checkout>;
    remote?<T>(input: Record<string, unknown>): Promise<T>;
    beforePush?(): Promise<void>;
    beforePull?(): Promise<void>;
    checkpoint?(files: Files): Promise<void>;
    onFetch?(listing: RemoteRefs): void;
    openReview?(number: number): void;
}
export interface SnapshotCodec<Delta> {
    encode(data: Uint8Array): string;
    validate(files: Files): void;
    changes(next: Files, base: Files): Promise<Delta>;
    apply(base: Files, changes: Delta): Promise<Files>;
}
export function visibleBranches({ defaultBranch, branches }: RemoteRefs, opened: string[]) {
    return [...new Set([...(defaultBranch ? [defaultBranch] : []), ...branches, ...opened])];
}

/** A new branch must start from a commit the origin can identify. */
export function branchRequest(
    session: Pick<RemoteSession<RemoteCheckout, unknown>, "checkout" | "outgoing">,
    name: string,
    create: boolean,
) {
    if (!create) return { action: "open" as const, branch: name };
    if (session.outgoing) throw new Error("Push your commits first.");
    const { branch, defaultBranch, pendingBranch, head } = session.checkout;
    const source = pendingBranch ? defaultBranch : branch;
    if (!source) throw new Error("Unknown default branch.");
    return { action: "branch" as const, branch: source, head, name };
}

/** Refresh remote refs and PR state without pulling changes into the worktree. */
export function watchRemote(active: () => WorkerClient | undefined) {
    let checking = false;
    const refresh = async () => {
        if (document.hidden || checking) return;
        const client = active();
        if (!client) return;
        checking = true;
        try {
            await client.request("git", { action: "fetch" });
        } catch {
            // Leave offline drafts intact. A manual fetch reports the error to the user.
        } finally {
            checking = false;
        }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
        clearInterval(timer);
        window.removeEventListener("focus", refresh);
        document.removeEventListener("visibilitychange", refresh);
    };
}

type Status = {
    version: string;
    changes: { path: string; index: string; worktree: string }[];
    mergeHead?: string;
};
type Review = { base: string; head: string; number: number; forkHead?: string; state?: string };
const changed = () => new Error("Repository changed. Reload before continuing.");
const indexChanged = ({ index }: { index: string }) => index !== " " && index !== "?";

/** Connect a browser Git worktree to an authenticated, revision-checked snapshot origin. */
export function createRemoteGit<Checkout extends RemoteCheckout, Delta>(
    worker: WorkerClient,
    session: RemoteSession<Checkout, Delta>,
    codec: SnapshotCodec<Delta>,
) {
    const index = new Map<string, string | null>();
    const snapshot = async () =>
        Object.fromEntries(
            [...(await worker.request<Map<string, Uint8Array>>("snapshot"))].map(([key, data]) => [
                key,
                codec.encode(data),
            ]),
        );
    const status = async (version: unknown) => {
        const current = await worker.request<Status>("git", { action: "read" });
        if (current.version !== version) throw changed();
        return current;
    };
    const origin = <T>(input: Record<string, unknown>) => {
        if (!session.remote) throw new Error("No Git origin configured.");
        const { branch, head } = session.checkout;
        return session.remote<T>({ ...input, branch, head });
    };
    const fetchOrigin = async () => {
        const checkout = session.checkout;
        const listing = await origin<RemoteRefs & { head: string }>({
            action: "fetch",
            pending: checkout.pendingBranch,
        });
        checkout.defaultBranch = listing.defaultBranch ?? checkout.defaultBranch;
        checkout.origin = listing.origin;
        checkout.branches.splice(0, checkout.branches.length, ...listing.branches);
        session.onFetch?.(checkout);
        if (!listing.origin && checkout.head !== listing.head)
            throw new Error(
                "New commits are available. Reopen the repository to refresh your working copy.",
            );
        return listing.head;
    };
    const install = async (next: Checkout, pull = false) => {
        await worker.request("git-checkout", {
            metadata: next.metadata,
            ...(pull ? { files: next.files } : {}),
        });
        session.checkout = { ...next, reviewOpen: next.reviewOpen ?? session.checkout.reviewOpen };
        index.clear();
        session.staged = false;
    };
    async function push(input: Record<string, unknown>) {
        await status(input.version);
        if (index.size) throw new Error("Commit or unstage your changes before pushing.");
        if (!session.outgoing) return;
        const worktree = await snapshot();
        while (session.outgoing) {
            const queue: PendingPush<Delta> = session.outgoing;
            const checkout = session.checkout;
            if (queue.defaultBranch !== checkout.defaultBranch)
                throw new Error("The default branch changed. Reopen the repository.");
            // Only send the oldest unpublished tree. Checkpoint each accepted remote tip.
            let files = queue.files;
            const [first, ...later] = queue.commits;
            if (!first) throw new Error("Invalid pending commit");
            for (const item of later.reverse()) files = await codec.apply(files, item.undo);
            await session.beforePush?.();
            const next = await session.request({
                action: "push",
                automatic: input.automatic === true,
                defaultBranch: queue.defaultBranch,
                branch: checkout.branch,
                head: queue.base,
                message: first.message,
                files,
                ...(checkout.pendingBranch ? { from: queue.defaultBranch } : {}),
            });
            if (next.branch !== checkout.branch) throw changed();
            if (queue.commits.length > 1) {
                session.checkout = { ...next, reviewOpen: next.reviewOpen ?? checkout.reviewOpen };
                session.outgoing = { ...queue, base: next.head, commits: queue.commits.slice(1) };
            } else {
                await install(next);
                session.outgoing = undefined;
            }
            await session.checkpoint?.(worktree);
        }
    }
    async function commit(input: Record<string, unknown>) {
        const { checkout, outgoing } = session;
        const { defaultBranch, branch } = checkout;
        const automatic = input.action === "autoCommit";
        if (automatic && (checkout.reviewOpen || index.size)) return { ok: false };
        if (!defaultBranch) throw new Error("Unknown default branch.");
        const state = await status(input.version);
        const baseline = outgoing?.files ?? checkout.files;
        let files = { ...baseline };
        let message = String(input.message ?? "").trim();
        let version = state.version;
        if (automatic) {
            const { path, content } = input;
            if (
                (branch === defaultBranch && input.defaultBranch !== defaultBranch) ||
                input.branch !== branch ||
                typeof path !== "string" ||
                typeof content !== "string"
            )
                throw new Error("Commit the changes manually.");
            const saved = codec.encode(new TextEncoder().encode(content));
            if ((await snapshot())[path] !== saved) throw changed();
            if (state.mergeHead || state.changes.some(indexChanged)) return { ok: false };
            if (baseline[path] === saved) return { ok: true };
            files[path] = saved;
            message = `Update ${path}`;
        } else if (input.all === true) {
            files = await snapshot();
            if (!message) message = `Update ${state.changes[0]?.path ?? "files"}`;
        } else {
            const staged = state.changes.filter(indexChanged);
            if (!staged[0]) throw new Error("No staged changes");
            for (const change of staged) {
                if (change.index === "D") {
                    delete files[change.path];
                    continue;
                }
                const value = index.get(change.path);
                if (value == null) throw new Error(`Stage ${change.path} again before committing`);
                files[change.path] = value;
            }
            if (!message) message = `Update ${staged[0].path}`;
        }
        if (message.length > 4000)
            throw new Error("Enter a commit message (up to 4000 characters)");
        codec.validate(files);
        const undo = await codec.changes(baseline, files);
        if (!Object.keys(undo as object).length) throw new Error("No staged changes");
        await session.beforePush?.();
        if (automatic) {
            await worker.request("git", { action: "stage", path: input.path, version });
            ({ version } = await worker.request<Status>("git", { action: "read" }));
        }
        const { head } = await worker.request<{ head: string }>("git", {
            action: "commit",
            message,
            version,
            ...(!automatic && input.all === true ? { all: true } : {}),
        });
        const metadata = await worker.request<Files>("git-metadata");
        session.outgoing = {
            base: outgoing?.base ?? checkout.head,
            defaultBranch: outgoing?.defaultBranch ?? defaultBranch,
            files,
            head,
            metadata,
            commits: [...(outgoing?.commits ?? []), { message, undo }],
        };
        index.clear();
        session.staged = false;
        return { ok: true, head };
    }
    return async <T>(input: Record<string, unknown>): Promise<T> => {
        const { checkout } = session;
        const { branch, head, defaultBranch } = checkout;
        const action = String(input.action);
        if (action === "fetch") {
            await fetchOrigin();
            return { ok: true } as T;
        }
        if (action === "pull") {
            const state = await status(input.version);
            if (
                checkout.pendingBranch ||
                session.outgoing ||
                state.changes.length ||
                state.mergeHead ||
                index.size
            )
                throw new Error("Save and commit changes before pulling.");
            if ((await fetchOrigin()) !== head) {
                const next = await session.request({ action: "pull", branch, head });
                if (next.branch !== branch || next.defaultBranch !== checkout.defaultBranch)
                    throw changed();
                await session.beforePull?.();
                await install(next, true);
            }
            return { ok: true } as T;
        }
        if (action === "push") {
            await push(input);
            return { ok: true } as T;
        }
        if (action === "commit" || action === "autoCommit") return (await commit(input)) as T;
        if (action === "commits") return { commits: [] } as T;
        if (["prFiles", "createPr", "reviewPr", "mergePr"].includes(action)) {
            if (action === "createPr") {
                const state = await status(input.version);
                if (session.outgoing) throw new Error("Push your commits first.");
                if (state.changes.length || checkout.pendingBranch)
                    throw new Error("Commit changes before opening a pull request.");
            }
            const result = await origin<T>(input);
            if (action === "createPr") checkout.reviewOpen = true;
            return result;
        }
        // Older clients request a comparison when opening an incoming PR.
        if (
            action === "checkConflicts" &&
            input.compare === true &&
            session.openReview &&
            input.target === branch
        ) {
            await status(input.version);
            const { pullRequests } = await origin<{ pullRequests: Review[] }>({
                action: "pulls",
                openOnly: true,
            });
            const matches = pullRequests.filter(
                (pr) => pr.base === branch && pr.head === input.branch && !pr.forkHead,
            );
            if (matches.length !== 1 || !matches[0])
                throw new Error("Open the pull request from its origin to review it.");
            session.openReview(matches[0].number);
            return { files: [], alreadyMerged: false } as T;
        }
        if (!["read", "branches", "diff", "diffReport", "stage", "unstage"].includes(action))
            throw new Error("Unsupported Git operation");
        const result = await worker.request<T>("git", input);
        if (action === "stage" || action === "unstage") {
            const path = String(input.path);
            if (action === "stage") {
                const bytes = (await worker.request<Map<string, Uint8Array>>("snapshot")).get(path);
                index.set(path, bytes ? codec.encode(bytes) : null);
            } else index.delete(path);
            session.staged = index.size > 0;
        }
        if (action !== "read" && action !== "branches") return result;
        const state = result as Record<string, unknown> & {
            localCapabilities?: string[];
            branchSync?: object;
        };
        const ahead = session.outgoing?.commits.length ?? 0;
        Object.assign(state, {
            head: session.outgoing?.head ?? head,
            ahead,
            branch,
            branches: visibleBranches(checkout, [branch]),
        });
        if (session.remote && !checkout.pendingBranch) state.upstream = `origin/${branch}`;
        const tip = checkout.origin?.find((item) => item.branch === branch);
        if (defaultBranch)
            state.branchSync = {
                ...state.branchSync,
                project: session.project,
                personalBranch: session.personalBranch,
                defaultBranch,
                reviewOpen: checkout.reviewOpen,
                unpublished: ahead,
                remoteChanged:
                    !!session.remote && !checkout.pendingBranch && !!tip && tip.oid !== head,
                pull: !!session.remote && !checkout.pendingBranch && !session.outgoing,
                push: !!session.remote,
            };
        state.localCapabilities = state.localCapabilities?.filter(
            (name) => name !== "checkConflicts",
        );
        if (action === "branches")
            state.branchActions = { fetch: false, origin: checkout.origin ?? [], removable: [] };
        else if (session.remote) {
            const openOnly = input.openPullRequestsOnly === true;
            state.origin = {
                name: checkout.provider,
                capabilities: ["fetch", "pull", "push", "createPr", "mergePr"],
                defaultBranch,
                pullRequests: [],
            };
            if (!(input.includePullRequests ?? openOnly)) state.pullRequestsLoaded = false;
            else
                try {
                    state.origin = await origin({ action: "pulls", openOnly });
                    if (openOnly) state.openPullRequestsOnly = true;
                } catch (error) {
                    state.originError = error instanceof Error ? error.message : String(error);
                }
        }
        return result;
    };
}
