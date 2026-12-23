import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceConnection } from "../../workspace/src/connection.js";
import type {
    GitBranchCommit,
    GitPullRequest,
    GitReviewFiles,
    GitState,
} from "../../workspace/src/git-types.js";
import { gitMergeMethods } from "../../workspace/src/git-types.js";
import {
    checkMerge,
    type PullRequestMergeProvider,
} from "../../workspace/src/pull-request-merge.js";
import type { BranchAction, BranchProject } from "./branch-sync.js";
import { element, gitIcon, gitLabel } from "./git-controls.js";
import { t } from "./i18n.js";

export interface OpenRequests {
    provider: string;
    canCreate: boolean;
    requests: GitPullRequest[];
}

/** Undefined while a provider cannot answer, so the caller never mistakes it for no provider. */
export const openRequests = (state: GitState): OpenRequests | undefined => {
    const origin = state.origin;
    if (!origin && !state.originError) return { provider: "", canCreate: false, requests: [] };
    if (!origin || state.originError) return undefined;
    return {
        provider: origin.name,
        canCreate: origin.capabilities.includes("createPr"),
        requests: origin.pullRequests.filter((pr) => (pr.state ?? "open") === "open"),
    };
};

export const requestsInto = (found: OpenRequests | undefined, branch: string | undefined) =>
    found && branch ? found.requests.filter((pr) => pr.base === branch) : [];

const lifetime = 30_000;
const cache = new Map<string, { at: number; task: Promise<OpenRequests | undefined> }>();
export const forgetPullRequests = (project?: string) => {
    if (project === undefined) cache.clear();
    else cache.delete(project);
};
/** Open requests of the repository behind `workspace`, shared by its branches. */
export const readPullRequests = (workspace: string, project: string) => {
    const hit = cache.get(project);
    if (hit && Date.now() - hit.at < lifetime) return hit.task;
    const task = pageWorkspace(workspace)
        .request<GitState>("git", { action: "read", openPullRequestsOnly: true })
        .then(openRequests, () => undefined);
    cache.set(project, { at: Date.now(), task });
    return task;
};

/** Resolve a host's selection against the same open requests as the branch picker. */
export const reviewRequest = async (workspace: string, project: BranchProject, number: number) => {
    const found = await readPullRequests(workspace, project.project);
    const request = requestsInto(found, project.branch).find((pr) => pr.number === number);
    if (!request) throw new Error(t("Repository changed. Reload before continuing."));
    return request;
};

const current = async (workspace: string, project: BranchProject) => {
    const state = await pageWorkspace(workspace).request<GitState>("git", { action: "branches" });
    if (
        state.branch !== project.branch ||
        state.branchSync?.defaultBranch !== project.defaultBranch ||
        (state.branchSync.project && state.branchSync.project !== project.project)
    )
        throw new Error("Repository changed. Reload before continuing.");
    return state;
};

/** Commit everything pending on the open branch, as a request or a direct merge carries it. */
export const commitPending = async (
    workspace: string,
    project: BranchProject,
    committed?: (workspace: string) => void,
) => {
    const state = await current(workspace, project);
    if (!state.head) throw new Error("Create a commit on a branch before merging.");
    if (state.mergeHead) throw new Error("Finish the pending merge before continuing.");
    if (!state.changes.length) return;
    await pageWorkspace(workspace).request("git", {
        action: "commit",
        version: state.version,
        all: true,
    });
    committed?.(workspace);
};

/** Commit pending work, push the open branch and make sure a request into `base` exists. */
export const requestPullRequest = async (
    workspace: string,
    project: BranchProject,
    base: string,
    /** Publish the branch up to this commit instead of its latest one. */
    commit?: string,
    committed?: (workspace: string) => void,
) => {
    const client = pageWorkspace(workspace);
    const found = openRequests(
        await client.request<GitState>("git", { action: "read", openPullRequestsOnly: true }),
    );
    if (!found?.canCreate) throw new Error("This workspace has no pull request provider.");
    let state = await current(workspace, project);
    if (!state.head) throw new Error("Create a commit on a branch before opening a pull request.");
    if (state.mergeHead) throw new Error("Finish the pending merge before continuing.");
    if (!state.branchSync?.push || base === state.branch)
        throw new Error("Repository changed. Reload before continuing.");
    // The latest state includes pending work. An earlier commit is published as it is.
    if (state.changes.length && !commit) {
        await client.request("git", { action: "commit", version: state.version, all: true });
        committed?.(workspace);
        state = await current(workspace, project);
    }
    await client.request("git", { action: "push", version: state.version, commit });
    const existing = found.requests.find(
        (pr) => !pr.forkHead && pr.head === state.branch && pr.base === base,
    );
    if (existing) return { number: existing.number };
    state = await current(workspace, project);
    await client.request("git", {
        action: "createPr",
        version: state.version,
        title: state.branch,
        body: "",
        base,
        draft: false,
        commit,
    });
    return {};
};

/** Make the request's head branch available as a local branch at the requested commit. */
export const preparePullRequest = async (
    workspace: string,
    pr: GitPullRequest,
    provider: string,
): Promise<GitState> => {
    const client = pageWorkspace(workspace);
    const read = () => client.request<GitState>("git", { action: "branches" });
    if (pr.forkHead)
        throw new Error(
            t("Pull requests from forks cannot be merged here. Open #{number} in {provider}.", {
                number: pr.number,
                provider,
            }),
        );
    let state = await read();
    if (state.branch !== pr.base) throw new Error("Repository changed. Reload before continuing.");
    if (state.branches.includes(pr.head)) {
        const local = state.branchActions?.removable.find(({ branch }) => branch === pr.head);
        if (local && local.oid !== pr.headCommit)
            throw new Error(
                t(
                    "Local {branch} differs from pull request #{number}. Open {branch} and pull it first.",
                    {
                        branch: pr.head,
                        number: pr.number,
                    },
                ),
            );
        return state;
    }
    const remote = () =>
        state.branchActions?.origin.find(
            ({ branch, oid }) => branch === pr.head && oid === pr.headCommit,
        );
    if (!remote() && state.branchActions?.fetch) {
        await client.request("git", { action: "fetch", version: state.version });
        state = await read();
    }
    const tip = remote();
    if (!tip)
        throw new Error(
            t("{branch} at pull request #{number} was not found on origin. Fetch and try again.", {
                branch: pr.head,
                number: pr.number,
            }),
        );
    await client.request("git", { action: "trackBranch", version: state.version, ...tip });
    return read();
};

/** Resolve once per comparison. A rejected merge never falls back to a direct push. */
export const mergeProvider = (
    workspace: string,
    { origin, version }: GitState,
): PullRequestMergeProvider | undefined => {
    const injected = workspaceConnection(workspace)?.pullRequestMerge;
    if (!injected && !origin?.capabilities.includes("mergePr")) return;
    const client = pageWorkspace(workspace);
    const methods = injected ? injected.methods : (origin?.mergeMethods ?? gitMergeMethods);
    const provider: PullRequestMergeProvider = {
        methods: [...methods],
        allowSkip: injected?.allowSkip,
        commitMessage: injected?.commitMessage,
        compare: injected?.compare?.bind(injected),
        async merge(input) {
            if (
                pageWorkspace(workspace) !== client ||
                workspaceConnection(workspace)?.pullRequestMerge !== injected
            )
                throw new Error("Repository changed. Reload before continuing.");
            checkMerge(injected ?? provider, input);
            if (injected) return injected.merge(input);
            const { pullRequest: pr, method } = input;
            await client.request("git", {
                action: "mergePr",
                version,
                number: pr.number,
                revision: JSON.stringify(pr),
                method,
            });
        },
    };
    return provider;
};

/** Read the current revision and capabilities together before preparing any local branch. */
export const readProviderReview = async (workspace: string, selected: GitPullRequest) => {
    const client = pageWorkspace(workspace);
    const state = await client.request<GitState>("git", {
        action: "read",
        includePullRequests: true,
        openPullRequestsOnly: true,
    });
    if (state.originError) throw new Error(state.originError);
    const { origin, version } = state;
    const pr = origin?.pullRequests.find((item) => item.number === selected.number);
    if (
        !origin ||
        !pr ||
        (pr.state ?? "open") !== "open" ||
        state.branch !== selected.base ||
        pr.base !== selected.base ||
        pr.head !== selected.head ||
        pr.forkHead !== selected.forkHead
    )
        throw new Error(t("Repository changed. Reload before continuing."));
    const { number, headCommit, base, baseCommit } = pr;
    const target = { number, headCommit, base, baseCommit };
    const read = (page: number) =>
        client.request<GitReviewFiles>("git", { action: "prFiles", version, ...target, page });
    return { pr, origin, version, target, read, provider: mergeProvider(workspace, state) };
};

const describe = (pr: GitPullRequest) => `#${pr.number} ${pr.title} · ${pr.forkHead ?? pr.head}`;

// The anchor of the list that was just dismissed, so that its own click does not reopen it.
let dismissed: { anchor: HTMLElement; at: number } | undefined;

interface MenuRow {
    title: string;
    parts: HTMLElement[];
    run: () => void;
}

/** A small menu below its anchor. */
const openMenu = (anchor: HTMLElement, label: string, rows: MenuRow[], next = false) => {
    // A second menu follows the first on the same anchor; only a click on the anchor is ignored.
    if (!next && dismissed?.anchor === anchor && performance.now() - dismissed.at < 400) return;
    const menu = element("div", "branch-requests-menu");
    menu.popover = "auto";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", label);
    for (const row of rows) {
        const item = element("button");
        item.type = "button";
        item.setAttribute("role", "menuitem");
        item.title = row.title;
        item.append(...row.parts);
        item.onclick = () => {
            menu.hidePopover();
            row.run();
        };
        menu.append(item);
    }
    menu.addEventListener("toggle", (event) => {
        if ((event as ToggleEvent).newState !== "closed") return;
        dismissed = { anchor, at: performance.now() };
        anchor.setAttribute("aria-expanded", "false");
        menu.remove();
    });
    menu.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const items = [...menu.querySelectorAll<HTMLElement>("button")];
        const next =
            items.indexOf(document.activeElement as HTMLElement) +
            (event.key === "ArrowDown" ? 1 : -1);
        items[(next + items.length) % items.length]?.focus();
    });
    // Inside the selector, so that an open branch list stays open behind the menu.
    (anchor.closest(".workspace-select") ?? document.body).append(menu);
    menu.showPopover();
    const rect = anchor.getBoundingClientRect();
    const width = menu.offsetWidth;
    menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - width - 8))}px`;
    menu.style.top = `${Math.min(rect.bottom + 4, innerHeight - menu.offsetHeight - 8)}px`;
    anchor.setAttribute("aria-expanded", "true");
    menu.querySelector("button")?.focus();
};

/** List pull requests in a small menu below its anchor. */
export const openRequestMenu = (
    anchor: HTMLElement,
    base: string,
    requests: GitPullRequest[],
    choose: (pr: GitPullRequest) => void,
) =>
    openMenu(
        anchor,
        t("Pull requests into {branch}", { branch: base }),
        requests.map((pr) => ({
            title: describe(pr),
            parts: [
                element("span", "branch-request-number", `#${pr.number}`),
                element("span", "branch-request-title", pr.title),
                element("span", "branch-request-head", pr.forkHead ?? pr.head),
            ],
            run: () => choose(pr),
        })),
    );

/**
 * List the branches that the open branch can be requested into. A branch that already has a
 * request from the open branch shows it; choosing that row brings the request up to date.
 */
export const openTargetMenu = (
    anchor: HTMLElement,
    branch: string,
    targets: string[],
    outgoing: GitPullRequest[],
    choose: (base: string) => void,
    direct = false,
) =>
    openMenu(
        anchor,
        t(direct ? "Merge {branch} into" : "Pull request from {branch}", { branch }),
        targets.map((base) => {
            if (direct)
                return {
                    title: t("Merge into {branch}", { branch: base }),
                    parts: [element("span", "branch-request-target", `→ ${base}`)],
                    run: () => choose(base),
                };
            const pr = outgoing.find((item) => item.base === base);
            const title = pr
                ? t("Update pull request #{number} into {branch}", {
                      number: pr.number,
                      branch: base,
                  })
                : t("Open a pull request into {branch}", { branch: base });
            return {
                title,
                parts: [
                    element(
                        "span",
                        pr ? "branch-request-number" : "branch-request-number new",
                        pr ? `#${pr.number}` : t("New"),
                    ),
                    element("span", "branch-request-target", `→ ${base}`),
                    element("span", "branch-request-title muted", pr?.title ?? ""),
                ],
                run: () => choose(base),
            };
        }),
    );

/** The commits of the open branch that a request into `base` can end at, newest first. */
export const readRequestCommits = (workspace: string, base: string) =>
    pageWorkspace(workspace)
        .request<{ commits?: GitBranchCommit[] }>("git", { action: "commits", base })
        .then(
            ({ commits }) => commits ?? [],
            () => [],
        );

/**
 * The second list of a new request: which commit of the open branch it ends at. The first row
 * is the latest state, which is what a request normally carries.
 */
export const openCommitMenu = (
    anchor: HTMLElement,
    base: string,
    commits: GitBranchCommit[],
    choose: (commit?: string) => void,
) =>
    openMenu(
        anchor,
        t("Commit to request into {branch}", { branch: base }),
        commits.map(({ oid, date, subject }, index) => ({
            title: `${oid.slice(0, 12)} · ${date.replace("T", " ").slice(0, 19)} · ${subject}`,
            parts: [
                element(
                    "span",
                    index ? "branch-request-number commit" : "branch-request-number new",
                    index ? oid.slice(0, 7) : t("Latest"),
                ),
                element("span", "branch-request-title", subject),
                element("span", "branch-request-head", date.slice(0, 10)),
            ],
            run: () => choose(index ? oid : undefined),
        })),
        true,
    );

/**
 * Beside the open branch: a button that lists where the branch can go, and the
 * `+N` control for requests waiting to be merged into the open branch.
 */
export const mountRequestChip = (
    selector: HTMLSelectElement,
    open: (pr: GitPullRequest) => void,
    create: (base: string, commit?: string) => void,
    /** The commits that a request into `base` can end at; fewer than two leave no choice. */
    commits: (base: string) => Promise<GitBranchCommit[]>,
    /** Without an injected provider the same button merges the branch directly. */
    merge: (base: string) => void,
) => {
    const request = element("button", "pbtn workspace-open-request");
    request.type = "button";
    request.hidden = true;
    request.setAttribute("aria-haspopup", "menu");
    const icons = { true: gitIcon("Merge"), false: gitIcon("Pull request") };
    const label = gitLabel("PR");
    let head = "";
    let targets: string[] = [];
    let outgoing: GitPullRequest[] = [];
    let direct = false;
    request.onclick = () =>
        targets.length &&
        openTargetMenu(
            request,
            head,
            targets,
            outgoing,
            async (base) => {
                if (direct) return merge(base);
                const found = await commits(base);
                if (found.length < 2) return create(base);
                openCommitMenu(request, base, found, (commit) => create(base, commit));
            },
            direct,
        );
    selector.parentElement?.append(request);
    const chip = element("button", "pbtn workspace-requests");
    chip.type = "button";
    chip.hidden = true;
    let base = "";
    let requests: GitPullRequest[] = [];
    chip.setAttribute("aria-haspopup", "menu");
    chip.onclick = () => openRequestMenu(chip, base, requests, open);
    selector.parentElement?.append(chip);
    return (
        branch?: string,
        found?: GitPullRequest[],
        into?: { head: string; targets: string[]; outgoing: GitPullRequest[]; direct?: boolean },
        running?: BranchAction,
    ) => {
        head = into?.head ?? "";
        targets = into?.targets ?? [];
        outgoing = into?.outgoing ?? [];
        direct = !!into?.direct;
        label.textContent = t(direct ? "Merge" : "PR");
        const icon = icons[`${direct}`];
        if (icon.parentElement !== request) request.replaceChildren(icon, label);
        request.hidden = !targets.length;
        request.disabled = selector.disabled || !!running;
        request.setAttribute("aria-busy", String(running === "request" || running === "merge"));
        request.title = t(direct ? "Merge {branch} into" : "Pull request from {branch}", {
            branch: head,
        });
        request.setAttribute("aria-label", request.title);
        base = branch ?? "";
        requests = found ?? [];
        chip.hidden = !base || !requests.length;
        chip.disabled = selector.disabled;
        chip.textContent = `+${requests.length}`;
        chip.title = t("{count} pull requests into {branch}", {
            count: requests.length,
            branch: base,
        });
        chip.setAttribute("aria-label", chip.title);
    };
};
