import { manifestDirectory } from "../../engine/src/core/files.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { canAutoCommit } from "../../workspace/src/git-sync.js";
import type { GitState } from "../../workspace/src/git-types.js";
import { showDialog } from "./edit-dialog.js";
import { element } from "./git-controls.js";
import { t } from "./i18n.js";
import type { WorkspaceOption } from "./workspace-options.js";

type Project = NonNullable<WorkspaceOption["sync"]>;
const storageKey = (project: Project) => `dooc.branch-settings:${project.project}`;

export const branchPreferences = (project: Project) => {
    try {
        const settings = JSON.parse(localStorage.getItem(storageKey(project)) ?? "{}");
        return { pull: settings.pull === true, commit: settings.commit === true };
    } catch {
        return { pull: false, commit: false };
    }
};

export const configureBranches = async (project: Project) => {
    const preferences = branchPreferences(project);
    const body = element("div", "branch-settings");
    const toggle = (text: string, enabled: boolean, value: boolean) => {
        const label = element("label");
        const input = element("input");
        input.type = "checkbox";
        input.disabled = !enabled;
        input.checked = enabled && value;
        label.append(input, text);
        body.append(label);
        return input;
    };
    const pull = toggle(t("Auto pull"), project.pull, preferences.pull);
    const commit = toggle(
        t("Auto commit on non-default branches"),
        !!project.defaultBranch,
        preferences.commit,
    );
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
    localStorage.setItem(
        storageKey(project),
        JSON.stringify({ pull: pull.checked, commit: commit.checked }),
    );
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
    if (!state.branchSync?.pull || state.branch !== branch)
        throw new Error("Repository changed. Reload before continuing.");
    if (!ready() || state.changes.length || state.mergeHead) {
        if (automatic) return false;
        throw new Error("Save and commit changes before pulling.");
    }
    if (automatic && state.upstream !== `origin/${branch}`) return false;
    await client.request("git", { action: "pull", version: state.version });
    return true;
};

export const commitSavedFile = async (
    workspace: string,
    project: Project,
    file: string,
    content: string,
) => {
    const client = pageWorkspace(workspace);
    const state = await client.request<GitState>("git", { action: "branches" });
    const path = manifestDirectory(state.branchWorkspaces?.manifest) + file;
    if (
        !state.branchSync ||
        (state.branchSync.project && state.branchSync.project !== project.project) ||
        state.branch !== project.branch ||
        !canAutoCommit(state, state.branchSync.defaultBranch) ||
        !state.changes.some(
            (change) => change.path === path && ["M", "?"].includes(change.worktree),
        ) ||
        !branchPreferences(project).commit
    )
        return false;
    await client.request("git", {
        action: "autoCommit",
        version: state.version,
        branch: state.branch,
        path,
        content,
    });
    return true;
};
