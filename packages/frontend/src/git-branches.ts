import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceConnection, workspaceId } from "../../workspace/src/connection.js";
import type { GitState } from "../../workspace/src/git-types.js";
import { connectServer } from "../../workspace/src/socket-connection.js";
import { showDialog, showNotice } from "./edit-dialog.js";
import { t } from "./i18n.js";
import { unusedBranches } from "./workspace-options.js";

export const resolveWorkspaceBranch = async (branch: string, create: boolean, source: string) => {
    const connection =
        workspaceConnection(source) ??
        (source === "local"
            ? await connectServer(
                  `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/workspace`,
                  true,
              )
            : undefined);
    if (!connection?.openBranch) throw new Error(t("Open a workspace to switch branches."));
    return connection.openBranch(branch, create);
};

export const openWorkspaceBranch = async (
    branch: string,
    create = false,
    workspace = workspaceId(),
    pane?: string,
    source = workspace,
): Promise<void> => {
    const next = await resolveWorkspaceBranch(branch, create, source);
    document.dispatchEvent(
        new CustomEvent("dooc:select-workspace", {
            detail: { id: next.id, from: workspace, pane },
        }),
    );
};

export const manageBranches = async (workspace: string, action: "fetch" | "delete") => {
    const client = pageWorkspace(workspace);
    const read = () => client.request<GitState>("git", { action: "branches" });
    const fetch = action === "fetch";
    let state = await read();
    if (fetch) {
        await client.request("git", { action: "fetch", version: state.version });
        state = await read();
    }
    const tips = unusedBranches(
        workspace,
        (fetch ? state.branchActions?.origin : state.branchActions?.removable) ?? [],
    );
    if (!tips.length) {
        await showNotice(t(fetch ? "No new branches on origin." : "No unused local branches."));
        return;
    }
    const body = document.createElement("div");
    const label = document.createElement("label");
    label.textContent = t("Branch name");
    const select = document.createElement("select");
    for (const { branch } of tips)
        select.add(new Option(fetch ? `origin/${branch}` : branch, branch));
    label.append(select);
    const hint = document.createElement("p");
    hint.textContent = t(
        fetch
            ? "Create a local tracking branch without switching workspaces."
            : "Only the local branch will be deleted. The branch on origin will be kept.",
    );
    body.append(label, hint);
    const answer = showDialog(t(fetch ? "Fetch from origin" : "Delete local branch"), body, [
        { value: "", label: t("Cancel") },
        {
            value: "confirm",
            label: t(fetch ? "Get branch" : "Delete local branch"),
            danger: !fetch,
        },
    ]);
    body.closest("dialog")?.classList.add("branch-creation");
    if ((await answer) !== "confirm" || workspaceId() !== workspace) return;
    const tip = unusedBranches(workspace, tips).find(({ branch }) => branch === select.value);
    if (!tip) throw new Error(t("Repository changed. Reload before continuing."));
    await client.request("git", {
        action: fetch ? "trackBranch" : "deleteBranch",
        version: state.version,
        ...tip,
    });
};

export const updateWorkspaceLocation = (state: GitState): void => {
    const location = document.querySelector<HTMLElement>(
        '.workspace-location[data-workspace-protocol="git"]',
    );
    const repo = location?.querySelector(".git-repo-name");
    const branch = location?.querySelector(".git-branch-caption");
    const caption = `[${state.branch || state.head.slice(0, 7)}]`;
    if (branch) branch.textContent = caption;
    if (location) location.title = `${repo?.textContent ?? state.repo}${caption}`;
};
