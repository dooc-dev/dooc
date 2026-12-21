import { pageWorkspace, type WorkspaceClient } from "../../workspace/src/client.js";
import { workspaceConnection, workspaceId } from "../../workspace/src/connection.js";
import { defaultCommitMessage } from "../../workspace/src/git-sync.js";
import type { GitReviewFiles, GitState } from "../../workspace/src/git-types.js";
import { mergeProvider } from "./branch-pull-requests.js";
import { branchPreferences, branchControls as createBranchControls } from "./branch-sync.js";
import { showDialog } from "./edit-dialog.js";
import { openWorkspaceBranch, updateWorkspaceLocation } from "./git-branches.js";
import { createPatchPreview, type GitFileView, gitFiles, groupChanges } from "./git-changes.js";
import { actionButton, button, disclosure, element, gitIcon } from "./git-controls.js";
import { fromBranch, type PullRequestView, showPullRequests } from "./git-pull-requests.js";
import { t } from "./i18n.js";

interface GitDrafts extends PullRequestView {
    message: string;
    branchName: string;
    files: GitFileView;
    view: "changes" | "pull-requests";
    focusPr?: number;
}

// Keep drafts across navigation without sharing them between repositories or branches.
const savedDrafts = new Map<string, GitDrafts>();
const lastFetch = new WeakMap<WorkspaceClient, number>();
let viewSequence = 0;
const draftsFor = (workspace: string, branch: string): GitDrafts => {
    const key = JSON.stringify([workspace, branch]);
    let drafts = savedDrafts.get(key);
    if (!drafts) {
        drafts = {
            pullRequests: new Map(),
            message: "",
            branchName: "",
            files: { filter: "", limits: {} },
            prFilter: "open",
            reviews: new Map(),
            reviewPages: new Map(),
            view: "changes",
            opened: new Set(),
        };
        savedDrafts.set(key, drafts);
    }
    return drafts;
};

export const reviewDraftsFor = (workspace: string, branch: string) =>
    draftsFor(workspace, branch).reviews;

window.addEventListener("beforeunload", (event) => {
    if (
        [...savedDrafts.values()].some(
            (drafts) => drafts.pullRequests.size || drafts.reviews.size || drafts.message,
        )
    )
        event.preventDefault();
});

export const mountGit = (
    host = document.getElementById("git-manager"),
    workspace = workspaceId(),
    onMerged?: (workspace: string, base: string) => Promise<string | undefined>,
): (() => void) | undefined => {
    if (!host || host.dataset.mounted) return;
    const client = pageWorkspace(workspace);
    const viewId = `git-${++viewSequence}`;
    host.dataset.mounted = "true";
    let state: GitState | undefined;
    let reportView = "only";
    let busy = false;
    let disposed = false;
    let refreshing = false;
    let refreshPending = false;
    let returnFocus: HTMLElement | null = null;
    let focusNewPr = false;
    let pushedBranch: string | undefined;
    let composing = false;
    let postponedRender = false;
    let snapshot = "";
    let readRevision = 0;
    let showPreview = createPatchPreview();
    let messageOwner: GitDrafts | undefined;
    let reviewPage: { key: string; data: Promise<GitReviewFiles> } | undefined;
    let readFailed = false;
    let fetchError = "";
    let fetchRequested = false;
    let queued: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    const feedback = element("div", "git-feedback");
    const notice = element("p", "git-notice");
    notice.setAttribute("role", "status");
    const controls = element("fieldset", "git-controls");
    feedback.hidden = true;
    const following = element("div", "git-actions");
    feedback.append(notice, following);
    host.replaceChildren(feedback, controls);
    const report = (kind: "working" | "success" | "error", message: string) => {
        feedback.dataset.kind = kind;
        feedback.hidden = !message;
        notice.textContent = message;
        following.replaceChildren();
    };

    // A diff, background read and click can share a server that accepts one Git request at a time.
    let tail: Promise<unknown> = Promise.resolve();
    const request = <T>(input: Record<string, unknown>) => {
        const run = () =>
            client.request<T>("git", input).catch((error: unknown) => {
                if (error instanceof Error) {
                    if (error.message.endsWith(" changed. Reload before continuing.")) {
                        if (input.action !== "read") queueSync();
                        throw new Error(t("Check the updated changes and try again."));
                    }
                    if (error.message === "A Git operation is running. Reload when it finishes.")
                        throw new Error(
                            t("Another Git operation is in progress. Try again shortly."),
                        );
                }
                throw error;
            });
        // Provider replies can take seconds. Local actions still check the displayed
        // version on the server and do not need to wait for remote review data.
        if (input.action === "read" || input.action === "prFiles") return run();
        const result = tail.then(run, run);
        tail = result;
        return result;
    };
    const load = async () => {
        const revision = ++readRevision;
        const view = state && draftsFor(workspace, state.branch || state.head);
        const includePullRequests = view?.view === "pull-requests";
        const next = await request<GitState>({
            action: "read",
            includePullRequests,
            ...(includePullRequests && view.prFilter === "open"
                ? { openPullRequestsOnly: true }
                : {}),
        }).catch((error) => {
            if (!disposed && revision === readRevision) throw error;
        });
        if (!next || disposed || revision !== readRevision) return;
        if (state && state.branch !== next.branch) showPreview = createPatchPreview();
        const signature = JSON.stringify([next, fetchError]);
        const changed = signature !== snapshot;
        snapshot = signature;
        if (state && (state.head !== next.head || state.branch !== next.branch))
            following.replaceChildren();
        state = next;
        const currentView = draftsFor(workspace, next.branch || next.head);
        if (pushedBranch !== next.branch) pushedBranch = undefined;
        const opening =
            pushedBranch &&
            currentView.view === "pull-requests" &&
            next.pullRequestsLoaded !== false &&
            !next.originError;
        if (opening) {
            pushedBranch = undefined;
            const matches =
                next.origin?.pullRequests.filter(
                    (pr) => (pr.state ?? "open") === "open" && fromBranch(pr, next.branch),
                ) ?? [];
            currentView.focusPr = matches[0]?.number;
            if (matches.length > 1) currentView.prBranch = next.branch;
            else if (currentView.focusPr !== undefined)
                currentView.opened.add(`pr:${currentView.focusPr}`);
            else {
                currentView.opened.add("new-pr");
                focusNewPr = true;
            }
        }
        if (
            currentView.view === "pull-requests" &&
            (next.pullRequestsLoaded === false ||
                (next.openPullRequestsOnly && currentView.prFilter !== "open"))
        )
            refreshPending = true;
        if (changed && workspaceId() === workspace) updateWorkspaceLocation(next);
        if (!busy && (changed || opening)) render();
    };
    const refresh = async () => {
        if (disposed || document.hidden) return;
        if (busy || refreshing) {
            refreshPending = true;
            return;
        }
        refreshing = true;
        refreshPending = false;
        const initial = !state;
        if (initial && !readFailed) report("working", t("Loading repository…"));
        try {
            if (
                fetchRequested &&
                state?.origin?.capabilities.includes("fetch") &&
                navigator.onLine !== false &&
                Date.now() - (lastFetch.get(client) ?? -Infinity) >= 120_000
            ) {
                lastFetch.set(client, Date.now());
                try {
                    await request({ action: "fetch", version: state.version });
                    fetchError = "";
                } catch (error) {
                    fetchError = error instanceof Error ? error.message : String(error);
                }
            }
            fetchRequested = false;
            if (busy || disposed || document.hidden) return;
            await load();
            if (!busy && (initial || readFailed)) report("success", "");
            readFailed = false;
            if (initial && state?.origin?.capabilities.includes("fetch") && !lastFetch.has(client))
                queueSync(true, 1200);
        } catch (error) {
            readFailed = true;
            if (!busy) report("error", error instanceof Error ? error.message : String(error));
        } finally {
            refreshing = false;
            if (refreshPending && !busy) void refresh();
        }
    };
    const queueSync = (remote = false, delay = 150) => {
        if (!host.isConnected) {
            dispose();
            return;
        }
        if (disposed || document.hidden) return;
        fetchRequested ||= remote;
        clearTimeout(queued);
        queued = setTimeout(() => void refresh(), delay);
    };
    let running: string | undefined;
    const showRunning = () => {
        if (!running) return;
        // Keep draft fields, path filters and file inspection usable between Git writes.
        for (const control of controls.querySelectorAll<HTMLButtonElement | HTMLSelectElement>(
            ".git-button, .git-branch-select select",
        ))
            control.disabled = true;
        const command =
            running === "push"
                ? controls.querySelector('[data-git-focus="Push"]')
                : returnFocus?.matches(".git-button") && controls.contains(returnFocus)
                  ? returnFocus
                  : running === "commit"
                    ? controls.querySelector(".git-commit .git-primary")
                    : null;
        if (!command) return;
        command.setAttribute("aria-busy", "true");
        if (!command.querySelector(".git-icon")) command.append(gitIcon("Commit"));
    };
    const lock = (action?: string) => {
        returnFocus = controls.contains(document.activeElement)
            ? (document.activeElement as HTMLElement)
            : null;
        busy = true;
        running =
            action &&
            ["commit", "push", "stage", "unstage", "stash", "restoreStash", "pull"].includes(action)
                ? action
                : undefined;
        controls.disabled = !running;
        showRunning();
        controls.setAttribute("aria-busy", "true");
        report("working", t("Working…"));
    };
    const unlock = () => {
        running = undefined;
        busy = controls.disabled = false;
        controls.removeAttribute("aria-busy");
        if (refreshPending) void refresh();
    };
    const previewDiff = async (version: string) => {
        if (busy || disposed) return;
        lock();
        try {
            const html = await request<string>({
                action: "diffReport",
                version,
                view: reportView,
                language: document.documentElement.lang,
                theme:
                    host.closest<HTMLElement>(".preview-pane")?.dataset.previewTheme ??
                    document.documentElement.dataset.theme,
            });
            if (disposed) return;
            // An opaque sandbox can follow fragments in a data URL, including when opened offline.
            const url = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(new Blob([html], { type: "text/html;charset=utf-8" }));
            });
            if (disposed) return;
            const preview = element("div", "git-report-preview");
            const frame = element("iframe");
            frame.title = t("Diff viewer");
            frame.setAttribute("sandbox", "");
            frame.src = url;
            const branch = element("span", "git-report-branch");
            const branchName =
                state?.branch || `${t("Detached HEAD")} · ${state?.head.slice(0, 8) ?? ""}`;
            branch.title = branchName;
            branch.append(gitIcon("Branch"), element("span", "", branchName));
            const actions = element("div", "git-report-actions");
            const download = element("a");
            download.title = t("Download HTML");
            download.setAttribute("aria-label", download.title);
            download.append(gitIcon("Download HTML"));
            download.href = url;
            download.download = "diff.html";
            const close = actionButton("Close", true);
            close.autofocus = true;
            close.onclick = () => close.closest("dialog")?.close();
            actions.append(download, close);
            preview.append(branch, actions, frame);
            report("success", "");
            await showDialog(frame.title, preview, []);
        } catch (error) {
            report("error", error instanceof Error ? error.message : String(error));
        } finally {
            unlock();
            returnFocus?.focus({ preventScroll: true });
            returnFocus = null;
        }
    };
    const startPullRequest = (forPush = false) => {
        if (busy || disposed || !state) return;
        following.replaceChildren();
        const drafts = draftsFor(workspace, state.branch || state.head);
        drafts.view = "pull-requests";
        drafts.prBranch = undefined;
        pushedBranch = forPush ? state.branch : undefined;
        drafts.focusPr = undefined;
        if (forPush) {
            drafts.prFilter = "open";
            drafts.opened.delete("new-pr");
        } else drafts.opened.add("new-pr");
        focusNewPr = !forPush;
        render();
        if (forPush || state.pullRequestsLoaded === false) void refresh();
    };
    const offerPush = (commit: GitState) =>
        following.append(
            button("Push", () => {
                if (state?.head === commit.head && state.branch === commit.branch)
                    void perform({ action: "push", version: state.version });
            }),
        );
    const perform = async (
        input: Record<string, unknown>,
        {
            saved,
            pushAfterCommit,
            merge,
        }: {
            saved?: () => void;
            pushAfterCommit?: boolean;
            merge?: () => Promise<void>;
        } = {},
    ) => {
        if (busy || disposed) return;
        let action = String(input.action);
        lock(action);
        // Discard any background read that started before this write.
        readRevision++;
        let completed = false;
        let newHead: string | undefined;
        const before = state;
        const refreshAfterWrite = () => {
            document.dispatchEvent(
                new CustomEvent("dooc:branch-status", { detail: { workspace, action } }),
            );
            return load();
        };
        try {
            const result = merge ? await merge() : await request<{ head?: string }>(input);
            completed = true;
            saved?.();
            const notice =
                merge && typeof input.base === "string"
                    ? await onMerged?.(workspace, input.base)
                    : undefined;
            await refreshAfterWrite();
            if (
                pushAfterCommit &&
                result?.head &&
                !disposed &&
                state?.branch === before?.branch &&
                state?.head === result.head &&
                state.origin?.capabilities.includes("push")
            ) {
                newHead = result.head;
                action = "push";
                running = "push";
                render();
                completed = false;
                await request({ action, version: state.version });
                completed = true;
                await refreshAfterWrite();
            }
            const messages: Record<string, string> = {
                stage: "Staged {path}",
                unstage: "Unstaged {path}",
                commit: pushAfterCommit
                    ? "Committed locally. Check the current branch before pushing."
                    : "Commit created",
                stash: "Changes stashed",
                restoreStash: "Stash restored",
                pull: "Pull complete",
                push: "Push complete",
                createPr: "Pull request created",
                updatePr: "Pull request updated",
                mergePr: "Pull request merged",
                reviewPr: "Review submitted",
            };
            report(
                notice ? "error" : "success",
                notice ?? t(messages[action] ?? "Done", { path: String(input.path ?? "") }),
            );
            const next = state;
            if (!next || disposed || next.branch !== before?.branch) return;
            if (
                action === "commit" &&
                next.head === result?.head &&
                next.branch &&
                next.origin?.capabilities.includes("push")
            )
                offerPush(next);
            if (
                action === "push" &&
                next.branch !== next.branchSync?.defaultBranch &&
                next.origin?.capabilities.includes("createPr")
            )
                following.append(button("Pull requests", () => startPullRequest(true)));
            if (action === "createPr") {
                const created = next.origin?.pullRequests.find(
                    (pr) =>
                        fromBranch(pr, next.branch) &&
                        pr.base === input.base &&
                        !before?.origin?.pullRequests.some((old) => old.number === pr.number),
                );
                if (created) {
                    const drafts = draftsFor(workspace, next.branch);
                    drafts.opened.add(`pr:${created.number}`);
                    drafts.focusPr = created.number;
                }
            }
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            if (!completed && !disposed) await load().catch(() => {});
            report(
                "error",
                completed
                    ? t("Operation completed, but reload failed: {error}", { error: detail })
                    : newHead
                      ? t("Committed locally. Push failed: {error}", { error: detail })
                      : detail,
            );
            if (!completed && state && newHead === state.head && state.branch === before?.branch)
                offerPush(state);
        } finally {
            unlock();
            render();
            returnFocus = null;
        }
    };
    const openBranch = async (branch: string, create = false, saved?: () => void) => {
        if (busy || disposed) return;
        lock();
        try {
            await openWorkspaceBranch(
                branch,
                create,
                workspace,
                host.closest<HTMLElement>("[data-pane-id]")?.dataset.paneId,
            );
            saved?.();
            report("success", "");
        } catch (error) {
            report("error", error instanceof Error ? error.message : String(error));
        } finally {
            unlock();
            returnFocus?.focus({ preventScroll: true });
            returnFocus = null;
        }
    };
    const render = () => {
        const current = state;
        if (!current || disposed) return;
        if (composing) {
            postponedRender = true;
            return;
        }
        const active = controls.contains(document.activeElement)
            ? (document.activeElement as HTMLElement)
            : document.activeElement === document.body
              ? returnFocus
              : null;
        const key = active?.dataset.gitFocus;
        const scope = active?.closest<HTMLElement>("[data-git-key]")?.dataset.gitKey;
        const selection =
            active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
                ? ([active.selectionStart, active.selectionEnd, active.selectionDirection] as const)
                : undefined;
        const scroller = host.closest<HTMLElement>(".preview-pane") ?? host.parentElement;
        const scrollTop = scroller?.scrollTop;
        const drafts = draftsFor(workspace, current.branch || current.head);
        try {
            const act = (input: Record<string, unknown>, saved?: () => void) =>
                perform({ version: current.version, ...input }, { saved });
            const previousMessage =
                messageOwner === drafts
                    ? controls.querySelector<HTMLTextAreaElement>(".git-commit textarea")
                    : null;
            messageOwner = drafts;
            const groups = groupChanges(current.changes);
            const origin = current.origin;
            const hasChanges = current.changes.length > 0;
            const changesPanel = element("section");
            changesPanel.id = `${viewId}-changes`;
            changesPanel.setAttribute("aria-label", t("Changes"));
            const pullRequestsPanel = element("section", "git-prs");
            pullRequestsPanel.id = `${viewId}-pull-requests`;
            pullRequestsPanel.setAttribute("aria-label", t("Pull requests"));
            const reviewing = drafts.view === "changes";
            changesPanel.hidden = !reviewing;
            pullRequestsPanel.hidden = reviewing;
            controls.replaceChildren();
            const header = element("header", "git-header");
            const identity = element("div", "git-identity");
            identity.append(gitIcon("Repository"), element("h1", "", current.repo));
            const toolbar = element("div", "git-toolbar");
            if (current.localCapabilities?.includes("diffReport")) {
                const generate = button(
                    "Generate diff viewer",
                    () => void previewDiff(current.version),
                    !current.head,
                );
                generate.title = current.head
                    ? t("Compare HEAD with saved document files")
                    : t("Create the first commit to compare saved files.");
                const mode = element("select");
                mode.setAttribute("aria-label", t("Diff viewer layout"));
                mode.dataset.gitFocus = "Diff viewer layout";
                for (const [value, name] of [
                    ["only", "Diff only"],
                    ["all", "Diff in all"],
                ] as const) {
                    const option = element("option", "", t(name));
                    option.value = value;
                    mode.append(option);
                }
                mode.value = reportView;
                mode.onchange = () => {
                    reportView = mode.value;
                };
                toolbar.append(mode, generate);
            }
            if (origin?.capabilities.includes("createPr") && !current.originError)
                toolbar.append(button("Create pull request", () => startPullRequest()));
            header.append(identity);
            controls.append(header);
            const branches = element("label", "git-branch-select");
            branches.append(gitIcon("Branch"));
            const select = element("select");
            select.dataset.gitFocus = "Branch";
            select.title = current.branch || t("Detached HEAD");
            select.setAttribute("aria-label", t("Branch"));
            for (const branch of [...new Set([current.branch, ...current.branches])]) {
                const option = element("option", "", branch || t("Detached HEAD"));
                option.value = branch;
                select.append(option);
            }
            select.onchange = () => {
                const selected = select.value;
                if (busy || selected === current.branch) return;
                select.disabled = true;
                void (async () => {
                    await openBranch(selected);
                    select.value = state?.branch ?? "";
                    select.disabled = false;
                })();
            };
            branches.append(select);
            const newBranch = disclosure("new-branch", drafts.opened);
            newBranch.className = "git-new-branch";
            newBranch.append(element("summary", "", t("New branch")));
            const sync = current.branchSync;
            const project = sync && {
                ...sync,
                project: sync.project ?? workspaceConnection(workspace)?.family ?? workspace,
                branch: current.branch,
            };
            const settings = project && createBranchControls(project, "create");
            const createBranch = element("form", "git-actions");
            const name = element("input");
            name.dataset.gitFocus = "New branch";
            name.placeholder = t("Branch name");
            name.setAttribute("aria-label", t("New branch"));
            name.required = true;
            name.maxLength = 256;
            name.value = drafts.branchName;
            const create = actionButton("Create branch");
            create.type = "submit";
            create.disabled = !current.head || !name.value.trim();
            name.oninput = () => {
                drafts.branchName = name.value;
                create.disabled = !current.head || !name.value.trim();
            };
            createBranch.append(name, create);
            createBranch.onsubmit = (event) => {
                event.preventDefault();
                if (!create.disabled)
                    void openBranch(name.value, true, () => {
                        settings?.save(name.value.trim());
                        drafts.branchName = "";
                        drafts.opened.delete("new-branch");
                    });
            };
            newBranch.append(createBranch);
            if (settings) newBranch.append(settings.body);
            if (!current.head)
                newBranch.append(
                    element("p", "git-hint", t("Create the first commit to switch branches.")),
                );
            const branchControls = element("div", "git-branches");
            branchControls.append(branches);
            const revision = element(
                "span",
                "git-revision",
                current.head ? current.head.slice(0, 7) : t("No commits yet"),
            );
            revision.title = current.head || t("No commits yet");
            branchControls.append(revision, newBranch);
            header.append(branchControls);
            if (toolbar.childElementCount) header.append(toolbar);
            const tabs = element("nav", "git-tabs");
            tabs.setAttribute("aria-label", t("Git views"));
            const prActions = origin?.capabilities.some((action) => action.endsWith("Pr"));
            for (const [view, label, count] of [
                ["changes", "Changes", current.changes.length],
                [
                    "pull-requests",
                    "Pull requests",
                    current.pullRequestsLoaded !== false &&
                    !current.originError &&
                    (prActions || origin?.pullRequests.length)
                        ? origin?.pullRequests.length
                        : undefined,
                ],
            ] as const) {
                const tab = element("a", "", t(label));
                if (count && drafts.view !== view)
                    tab.append(element("span", "git-count", String(count)));
                tab.href = `#${viewId}-${view}`;
                tab.dataset.gitView = view;
                tab.dataset.gitFocus = `tab:${view}`;
                tab.setAttribute("aria-controls", `${viewId}-${view}`);
                if (drafts.view === view) tab.setAttribute("aria-current", "page");
                tab.onclick = (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (drafts.view !== view) {
                        drafts.view = view;
                        if (view === "changes") {
                            pushedBranch = undefined;
                            focusNewPr = false;
                            drafts.focusPr = undefined;
                        }
                        render();
                        if (view === "pull-requests" && current.pullRequestsLoaded === false)
                            void refresh();
                    }
                };
                tabs.append(tab);
            }
            const layout = element("div", "git-workspace");
            const content = element("div", "git-content");
            const rail = element("div", "git-side");
            content.append(changesPanel, pullRequestsPanel);
            layout.append(content, rail);
            controls.append(tabs, layout);

            if (reviewing)
                changesPanel.append(
                    gitFiles(
                        groups,
                        drafts.files,
                        viewId,
                        (path, side) =>
                            request({ action: "diff", version: current.version, path, side }),
                        (action, path) => void act({ action, path }),
                        showPreview,
                        current.version,
                        !!current.scopedDiff,
                        tabs,
                    ),
                );
            const commit = element("form", "git-form git-commit");
            commit.hidden = !reviewing;
            commit.setAttribute("aria-label", t("Commit"));
            const canPush = !!current.branch && !!origin?.capabilities.includes("push");
            const pushByDefault = canPush && (!project || branchPreferences(project).push);
            const save = actionButton(pushByDefault ? "Commit and push" : "Commit");
            save.type = "submit";
            save.className += " git-primary";
            const submitCommit = (push: boolean) => {
                const submitted = drafts.message;
                if (!save.disabled)
                    void perform(
                        { action: "commit", version: current.version, message: submitted },
                        {
                            pushAfterCommit: push,
                            saved() {
                                if (drafts.message === submitted) drafts.message = "";
                                drafts.opened.delete("commit-options");
                            },
                        },
                    );
            };
            const commitActions = element("div", "git-actions git-commit-actions");
            commitActions.append(save);
            const alternate = button(pushByDefault ? "Commit only" : "Commit and push", () =>
                submitCommit(!pushByDefault),
            );
            if (canPush) {
                const options = disclosure("commit-options", drafts.opened);
                options.className = "git-commit-options";
                const summary = element("summary");
                summary.title = t("Commit options");
                summary.setAttribute("aria-label", summary.title);
                options.append(summary, alternate);
                commitActions.append(options);
            }
            if (groups.staged.length) {
                const staged = element(
                    "span",
                    "git-staged-total",
                    t("{count} staged", { count: groups.staged.length }),
                );
                staged.id = `${viewId}-staged-total`;
                save.setAttribute("aria-describedby", staged.id);
                commitActions.append(staged);
            }
            const validate = () => {
                alternate.disabled = save.disabled =
                    busy ||
                    (!groups.staged.length && !current.mergeHead) ||
                    !!groups.conflicts.length;
            };
            const message = previousMessage ?? element("textarea");
            message.dataset.gitFocus = "Commit message";
            // A blank message is replaced by this default when the commit is created.
            message.placeholder = defaultCommitMessage(current);
            message.setAttribute("aria-label", t("Commit message"));
            message.maxLength = 65_536;
            message.rows = 2;
            if (message.value !== drafts.message) message.value = drafts.message;
            message.oninput = () => {
                drafts.message = message.value;
                validate();
            };
            if (current.mergeHead)
                commit.append(
                    element(
                        "p",
                        "git-hint",
                        t("Pending merge · {commit}", { commit: current.mergeHead.slice(0, 7) }),
                    ),
                );
            if (
                reviewing &&
                (groups.staged.length || current.mergeHead) &&
                !groups.conflicts.length
            ) {
                const jump = button("Commit", () => message.focus());
                jump.className += " git-commit-jump";
                tabs.append(jump);
            }
            validate();
            commit.append(message, commitActions);
            if (groups.conflicts.length)
                commit.append(
                    element(
                        "p",
                        "git-error",
                        t("Resolve and stage conflicted files before committing."),
                    ),
                );
            commit.onsubmit = (event) => {
                event.preventDefault();
                submitCommit(pushByDefault);
            };
            rail.append(commit);

            const synchronization = element("section", "git-sync");
            synchronization.setAttribute("aria-label", t("Synchronization"));
            const remoteTitle = element("h2", "git-section-title");
            remoteTitle.append(
                gitIcon("Synchronization"),
                element("span", "", t("Synchronization")),
            );
            if (origin) remoteTitle.append(element("span", "git-provider", origin.name));
            synchronization.append(remoteTitle);
            if (current.upstream) {
                synchronization.append(element("code", "git-upstream", current.upstream));
                const counts = element(
                    "p",
                    "git-tracking",
                    !current.ahead && !current.behind
                        ? t("Up to date")
                        : [
                              current.ahead && t("{count} ahead", { count: current.ahead }),
                              current.behind && t("{count} behind", { count: current.behind }),
                          ]
                              .filter(Boolean)
                              .join(" · "),
                );
                if (!fetchError) synchronization.append(counts);
            } else if (origin)
                synchronization.append(element("p", "git-hint", t("No upstream branch")));
            const remoteActions = element("div", "git-actions");
            for (const [action, label] of [
                ["pull", "Pull (fast-forward)"],
                ["push", "Push"],
            ] as const) {
                if (!origin?.capabilities.includes(action)) continue;
                const control = button(
                    label,
                    () => void act({ action }),
                    !current.branch ||
                        !current.head ||
                        (action === "push" && sync?.unpublished === 0) ||
                        (action === "pull" &&
                            (hasChanges || !!current.mergeHead || !!sync?.unpublished)),
                );
                if (action === "pull") {
                    control.replaceChildren(gitIcon(label), element("span", "", t("Pull")));
                    if (hasChanges) control.title = t("A clean working tree is required to pull.");
                }
                remoteActions.append(control);
            }
            synchronization.append(remoteActions);
            if (origin && fetchError)
                synchronization.append(
                    element("p", "git-error", t("Fetch failed: {error}", { error: fetchError })),
                );
            if (current.originError && reviewing)
                synchronization.append(element("p", "git-error", current.originError));
            if (origin || current.upstream || current.originError) rail.append(synchronization);

            if (
                current.localCapabilities === undefined ||
                current.localCapabilities.includes(current.stash ? "restoreStash" : "stash")
            ) {
                const stash = element("section", "git-stash");
                stash.hidden = !reviewing;
                if (current.stash) stash.append(element("p", "git-hint", current.stash.label));
                const stashAction = current.stash ? "Restore stash" : "Stash changes";
                const stashButton = button(
                    stashAction,
                    () => void act({ action: current.stash ? "restoreStash" : "stash" }),
                    !!current.mergeHead ||
                        (current.stash
                            ? hasChanges
                            : !hasChanges || !current.head || !!groups.conflicts.length),
                );
                stashButton.replaceChildren(gitIcon("Stash"), element("span", "", t(stashAction)));
                stash.append(stashButton);
                if (current.stash && hasChanges)
                    stash.append(
                        element(
                            "p",
                            "git-hint",
                            t("Commit your changes before restoring the stash."),
                        ),
                    );
                if (current.stash || hasChanges) rail.append(stash);
            }
            if (!reviewing) {
                const provider = mergeProvider(workspace, current);
                showPullRequests(
                    pullRequestsPanel,
                    tabs,
                    current,
                    drafts,
                    act,
                    render,
                    () => void refresh(),
                    (target, page) => {
                        // Local edits do not change a review between two pinned commits.
                        const key = JSON.stringify([origin?.name, origin?.url, target, page]);
                        if (target.baseCommit && reviewPage?.key === key) return reviewPage.data;
                        const data = request<GitReviewFiles>({
                            action: "prFiles",
                            version: current.version,
                            ...target,
                            page,
                        });
                        if (target.baseCommit) {
                            reviewPage = { key, data };
                            void data.catch(() => {
                                if (reviewPage?.data === data) reviewPage = undefined;
                            });
                        }
                        return data;
                    },
                    workspaceConnection(workspace)?.allowDraftPr,
                    provider && {
                        ...provider,
                        merge: (input) =>
                            perform(
                                { action: "mergePr", base: input.pullRequest.base },
                                { merge: () => provider.merge(input) },
                            ),
                    },
                );
            }
        } finally {
            showRunning();
            if (active) {
                const owner = scope
                    ? controls.querySelector(`[data-git-key="${CSS.escape(scope)}"]`)
                    : controls;
                const next = key
                    ? owner?.querySelector<HTMLElement>(`[data-git-focus="${CSS.escape(key)}"]`)
                    : [
                          ...(owner?.querySelectorAll<HTMLElement>(
                              "button, summary, select, input",
                          ) ?? []),
                      ].find(
                          (node) =>
                              node.tagName === active.tagName &&
                              node.textContent === active.textContent,
                      );
                const fileTarget =
                    !next && key?.startsWith("stage:")
                        ? controls.querySelector<HTMLElement>(
                              `[data-git-focus="${CSS.escape(`diff:${key.slice(6)}`)}"]`,
                          )
                        : null;
                if (fileTarget) fileTarget.focus({ preventScroll: true });
                else if (next) {
                    next.focus({ preventScroll: true });
                    if (
                        selection &&
                        (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement) &&
                        selection[0] !== null
                    )
                        next.setSelectionRange(
                            selection[0],
                            selection[1],
                            selection[2] ?? undefined,
                        );
                } else {
                    controls.tabIndex = -1;
                    controls.focus({ preventScroll: true });
                }
                if (scrollTop !== undefined && scroller) scroller.scrollTop = scrollTop;
            }
        }
        if (drafts.focusPr !== undefined && current.pullRequestsLoaded !== false) {
            controls.querySelector<HTMLElement>(`[data-git-focus="pr:${drafts.focusPr}"]`)?.focus();
            drafts.focusPr = undefined;
        } else if (focusNewPr && current.pullRequestsLoaded !== false) {
            const title = controls.querySelector<HTMLInputElement>(
                `#${viewId}-pull-requests input`,
            );
            if (title) {
                title.focus();
                focusNewPr = false;
            }
        }
    };
    const stopChanges = client.on("change", (data) => {
        if ((data as { kind?: string }).kind === "content") queueSync();
    });
    const wake = () => queueSync(true);
    const reconnect = () => {
        if (fetchError) lastFetch.delete(client);
        wake();
    };
    const watchVisibility = () => {
        clearInterval(poll);
        clearTimeout(queued);
        if (!document.hidden) {
            poll = setInterval(wake, 30_000);
            wake();
        }
    };
    const relocalize = () => {
        showPreview = createPatchPreview();
        render();
    };
    controls.addEventListener("compositionstart", () => {
        composing = true;
    });
    controls.addEventListener("compositionend", () => {
        composing = false;
        if (postponedRender) {
            postponedRender = false;
            setTimeout(render, 0);
        }
    });
    document.addEventListener("docs:branch-preferences", render);
    document.addEventListener("docs:ui-language", relocalize);
    document.addEventListener("visibilitychange", watchVisibility);
    window.addEventListener("focus", wake);
    window.addEventListener("online", reconnect);
    if (!document.hidden) {
        poll = setInterval(wake, 30_000);
        void refresh();
    }
    function dispose() {
        disposed = true;
        stopChanges();
        clearTimeout(queued);
        clearInterval(poll);
        document.removeEventListener("visibilitychange", watchVisibility);
        window.removeEventListener("focus", wake);
        window.removeEventListener("online", reconnect);
        document.removeEventListener("docs:branch-preferences", render);
        document.removeEventListener("docs:ui-language", relocalize);
        if (host) delete host.dataset.mounted;
    }
    return dispose;
};
