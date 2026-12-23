import { manifestDirectory } from "../../engine/src/core/files.js";
import { pageWorkspace, type WorkspaceClient } from "../../workspace/src/client.js";
import { canAutoCommit, defaultCommitMessage } from "../../workspace/src/git-sync.js";
import type { GitState } from "../../workspace/src/git-types.js";
import { showDialog } from "./edit-dialog.js";
import { titledField } from "./form-controls.js";
import { groupChanges } from "./git-changes.js";
import { element, gitIcon, gitLabel } from "./git-controls.js";
import { t } from "./i18n.js";
import type { WorkspaceOption } from "./workspace-options.js";

export type BranchProject = NonNullable<WorkspaceOption["sync"]>;

type Preferences = { pull: boolean; commit: boolean; push: boolean };
const storageKey = ({ project, branch, defaultBranch }: BranchProject) =>
    `dooc.branch-settings:${JSON.stringify([project, branch, branch === defaultBranch])}`;

export const branchPreferences = (project: BranchProject): Preferences => {
    const working = !!project.defaultBranch && project.branch !== project.defaultBranch;
    const personal = working && project.branch === project.personalBranch;
    try {
        const value = localStorage.getItem(storageKey(project));
        const old = JSON.parse(
            localStorage.getItem(`dooc.branch-settings:${project.project}`) ?? "{}",
        );
        const saved = value ? JSON.parse(value) : {};
        return {
            pull: old.pull === true,
            commit: (saved.commit ?? (working ? old.commit : undefined) ?? personal) === true,
            push: (saved.push ?? personal) === true && project.push === true,
        };
    } catch {
        return { pull: false, commit: false, push: false };
    }
};

export type BranchShortcut = "commit" | "push" | "pull";
export type BranchAction = BranchShortcut | "request" | "merge";

export function mountBranchShortcuts(
    selector: HTMLSelectElement,
    run: (action: BranchShortcut) => void,
) {
    const shortcut = (action: BranchShortcut, label: "Commit" | "Push" | "Pull") => {
        const button = element("button", `pbtn workspace-${action}`);
        button.type = "button";
        button.dataset.i18nTitle = button.dataset.i18nAriaLabel = label;
        button.title = t(label);
        button.setAttribute("aria-label", button.title);
        button.append(gitIcon(label), gitLabel(label));
        button.onclick = () => run(action);
        selector.parentElement?.append(button);
        return button;
    };
    const commit = shortcut("commit", "Commit");
    const push = shortcut("push", "Push");
    const pull = shortcut("pull", "Pull");
    return (project?: BranchProject, running?: BranchAction) => {
        const auto = project && branchPreferences(project);
        commit.hidden = !project || !!auto?.commit;
        push.hidden = !project?.push || !!auto?.push;
        pull.hidden = !project?.remoteChanged;
        commit.dataset.pending = String(!!selector.dataset.change);
        push.dataset.pending = String(!!project?.firstPush || (project?.unpublished ?? 0) > 0);
        commit.disabled = push.disabled = pull.disabled = selector.disabled || !!running;
        commit.setAttribute("aria-busy", String(running === "commit"));
        push.setAttribute("aria-busy", String(running === "push"));
        pull.setAttribute("aria-busy", String(running === "pull"));
    };
}

const matchesBranch = (state: GitState, project: BranchProject) =>
    state.branch === project.branch &&
    state.branchSync?.defaultBranch === project.defaultBranch &&
    (!state.branchSync.project || state.branchSync.project === project.project);

export async function pushBranch(workspace: string, project: BranchProject) {
    const client = pageWorkspace(workspace);
    const state = await client.request<GitState>("git", { action: "branches" });
    if (!state.branchSync?.push || !matchesBranch(state, project))
        throw new Error("Repository changed. Reload before continuing.");
    if (state.branchSync.unpublished === 0) return false;
    await client.request("git", { action: "push", version: state.version });
    return true;
}

// An intervening commit must never be published by an earlier commit's Auto push.
const pushCommittedHead = async (client: WorkspaceClient, project: BranchProject, head: string) => {
    const next = await client.request<GitState>("git", { action: "branches" });
    if (
        next.head !== head ||
        !matchesBranch(next, project) ||
        !next.branchSync?.push ||
        next.branchSync.reviewOpen ||
        !branchPreferences(project).push
    )
        return false;
    await client.request("git", { action: "push", version: next.version, automatic: true });
    return true;
};

const confirmBranchCommit = async (
    client: WorkspaceClient,
    project: BranchProject,
    ready: () => boolean,
    prepare?: () => Promise<boolean>,
) => {
    const controller = new AbortController();
    const body = element("div", "dialog-fields branch-commit");
    const summary = element("small", "", `${project.branch} · ${t("Loading…")}`);
    summary.setAttribute("role", "status");
    const message = element("textarea");
    message.rows = 2;
    message.maxLength = 65_536;
    body.append(summary, titledField(t("Commit message"), message));
    const answer = showDialog(
        t("Commit message"),
        body,
        [
            { value: "", label: t("Cancel") },
            {
                value: "commit",
                label: t(branchPreferences(project).push ? "Commit and push" : "Commit"),
            },
        ],
        controller.signal,
    );
    const dialog = body.closest("dialog") as HTMLDialogElement;
    const submit = dialog.querySelector(".dialog-actions button:last-child") as HTMLButtonElement;
    submit.disabled = true;
    let edited = false;
    const markEdited = () => {
        edited = true;
    };
    message.addEventListener("input", markEdited);
    message.addEventListener("compositionstart", markEdited);
    message.onkeydown = (event) => {
        if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        submit.click();
    };
    message.focus();

    try {
        if (prepare && (!(await prepare()) || !ready())) return;
        if (!dialog.open) return;
        // Cancel releases the header even if the branch read is still running.
        const state = await Promise.race([
            client.request<GitState>("git", { action: "branches" }),
            answer.then(() => undefined),
        ]);
        if (!state || !dialog.open || !ready()) return;
        if (!matchesBranch(state, project))
            throw new Error("Repository changed. Reload before continuing.");
        const { staged, conflicts } = groupChanges(state.changes);
        if (conflicts.length)
            throw new Error("Resolve and stage conflicted files before committing.");
        if (!state.mergeHead && !state.changes.length) return "No changes to commit";

        // Respect a prepared index, including partially staged files and resolved merges.
        const all = !state.mergeHead && !staged.length;
        const scope = state.mergeHead
            ? t("Pending merge · {commit}", { commit: state.mergeHead.slice(0, 7) })
            : all
              ? t("All changes ({count})", { count: state.changes.length })
              : t("Staged changes only ({count})", { count: staged.length });
        summary.textContent = `${project.branch} · ${scope}`;
        message.setAttribute("aria-description", summary.textContent);
        message.placeholder = defaultCommitMessage(state, all);
        if (!edited) {
            message.value = message.placeholder;
            if (document.activeElement === message) message.select();
        }
        const push = !!state.branchSync?.push && branchPreferences(project).push;
        submit.textContent = t(push ? "Commit and push" : "Commit");
        submit.disabled = false;
        if ((await answer) !== "commit") return;
        return { version: state.version, all, message: message.value, push };
    } finally {
        controller.abort();
    }
};

export async function commitBranch(
    workspace: string,
    project: BranchProject,
    ready: () => boolean,
    committed?: (workspace: string) => void,
    prepare?: () => Promise<boolean>,
) {
    const client = pageWorkspace(workspace);
    const confirmed = await confirmBranchCommit(client, project, ready, prepare);
    if (!confirmed || typeof confirmed === "string") return confirmed;
    if (!ready()) return;
    const { push, ...input } = confirmed;
    const result = await client.request<{ head?: string }>("git", { action: "commit", ...input });
    committed?.(workspace);
    if (!push) return "Commit created";
    try {
        if (result?.head && (await pushCommittedHead(client, project, result.head)))
            return "Push complete";
        return "Committed locally. Check the current branch before pushing.";
    } catch (error) {
        throw new Error(
            t("Committed locally. Push failed: {error}", {
                error: error instanceof Error ? error.message : String(error),
            }),
        );
    }
}

export function branchControls(
    project: BranchProject,
    mode: "settings" | "create" | "row" = "settings",
) {
    const preferences =
        mode === "create"
            ? { pull: false, commit: false, push: false }
            : branchPreferences(project);
    const body = element("div", "branch-settings");
    const toggle = (text: string, enabled: boolean, value: boolean) => {
        const label = element("label");
        const input = element("input");
        input.type = "checkbox";
        input.disabled = !enabled;
        input.checked = enabled && value;
        if (mode === "row") {
            input.setAttribute("aria-label", `${project.branch} · ${text}`);
            label.title = text;
            label.append(input);
        } else label.append(input, document.createTextNode(text));
        body.append(label);
        return input;
    };
    const pull =
        mode === "settings" ? toggle(t("Auto pull"), project.pull, preferences.pull) : null;
    const commit = toggle(t("Auto commit"), !!project.defaultBranch, preferences.commit);
    const push = toggle(t("Auto push"), !!project.push, preferences.push);
    return {
        body,
        save(branch = project.branch) {
            if (pull && !pull.disabled) {
                const key = `dooc.branch-settings:${project.project}`;
                const shared = JSON.parse(localStorage.getItem(key) ?? "{}");
                localStorage.setItem(key, JSON.stringify({ ...shared, pull: pull.checked }));
            }
            localStorage.setItem(
                storageKey({ ...project, branch }),
                JSON.stringify({
                    commit: commit.checked,
                    push: push.checked,
                }),
            );
            document.dispatchEvent(new Event("docs:branch-preferences"));
        },
    };
}

export const configureBranches = async (project: BranchProject) => {
    const { body, save } = branchControls(project);
    body.prepend(element("strong", "", project.branch));
    body.append(
        element(
            "small",
            "",
            project.defaultBranch
                ? t("Default branch: {branch}", { branch: project.defaultBranch })
                : t("Default branch unknown"),
        ),
    );
    const result = await showDialog(t("Branch settings"), body, [
        { value: "", label: t("Cancel") },
        { value: "save", label: t("Save") },
    ]);
    if (result !== "save") return false;
    save();
    return true;
};

export const pullBranch = async (
    workspace: string,
    branch: string,
    ready: () => boolean,
    automatic = false,
) => {
    const client = pageWorkspace(workspace);
    const state = await client.request<GitState>("git", { action: "branches" });
    if (state.branchSync?.unpublished) {
        if (automatic) return false;
        throw new Error("Cannot pull with unpublished commits.");
    }
    if (!state.branchSync?.pull || state.branch !== branch)
        throw new Error("Repository changed. Reload before continuing.");
    if (!ready() || state.changes.length || state.mergeHead) {
        if (automatic) return false;
        throw new Error("Save and commit changes before pulling.");
    }
    if (automatic && (state.ahead > 0 || state.upstream !== `origin/${branch}`)) return false;
    await client.request("git", { action: "pull", version: state.version });
    return true;
};

export const commitSavedFile = async (
    workspace: string,
    project: BranchProject,
    file: string,
    content: string,
    committed?: (workspace: string) => void,
) => {
    const client = pageWorkspace(workspace);
    const state = await client.request<GitState>("git", { action: "branches" });
    const path = manifestDirectory(state.branchWorkspaces?.manifest) + file;
    const preferences = branchPreferences(project);
    if (
        !matchesBranch(state, project) ||
        !canAutoCommit(state, project.defaultBranch, preferences.commit) ||
        !state.changes.some(
            (change) => change.path === path && ["M", "?"].includes(change.worktree),
        ) ||
        !preferences.commit
    )
        return false;
    const result = await client.request<{ head?: string }>("git", {
        action: "autoCommit",
        version: state.version,
        branch: state.branch,
        ...(state.branch === project.defaultBranch ? { defaultBranch: project.defaultBranch } : {}),
        path,
        content,
    });
    committed?.(workspace);
    if (preferences.push && result?.head) await pushCommittedHead(client, project, result.head);
    return true;
};
