Open a working folder to edit its files. A manifest identifies a document inside the folder, and one repository can contain several documents. Each preview pane keeps its own workspace. Navigation and edits apply to the active pane.

| Source | Where changes persist | Start here |
| --- | --- | --- |
| Folder opened from the CLI | Files in the working folder | `dooc editor run ./handbook` or `dooc editor run .` from its root |
| Git clone opened with `--repo` | A saved local clone for editing; a temporary clone for viewing | [Repository commands](dooc-docs/contents/md/cli.md#git-repositories) |
| Folder on this device | The folder you grant the browser access to | **Open project → Folder**. Use **Clone** or **New** for an empty folder. |
| Browser-managed folder | This browser origin's private storage | Select **Browser storage** to keep the files in this browser. Reopen the document from **Folder → Open from**. |
| Connected workspace server | The server's selected workspace | `dooc editor run --workspace-url wss://workspace.example/` |

When you pass a local folder to the CLI, the app uses a WebSocket at the server origin root to read and write those files. A folder opened with the browser picker uses the workspace Worker. Each source handles its own saves and change notifications. The optional editor presence relay shares participant status.

## Workspaces and branches

In the left sidebar, click the repository and branch name to open **Open project** for the active pane. Click the arrow at the right to collapse or expand the workspace tools.

In the editor header, select a branch name to open it. Each row has a branch name and two checkboxes. The default branch always appears first. The gear opens branch settings. Longer lists scroll after seven rows, keeping **Create**, **Merge** and **Delete** at the bottom. Hover over a shortened name to see it in full. Historical workspaces show their version number. The active pane's label is underlined. Git changes determine the text color: added or untracked files are green, modifications orange, and deletions red.

A branch must contain the selected manifest at the same repository path. Unavailable branches remain visible in red with an information icon; hover or keyboard focus explains why they cannot be selected. **Create** is disabled until the manifest is committed in `HEAD`. Enter a valid Git branch name in its dialog to create a branch from the latest commit. Unsaved edits stay in the original workspace.

Choose **View settings → Split view** to show two branch selectors in preview-pane order. Choosing a branch in either selector affects only its pane; clicking a preview pane makes its navigation and editing context active. Switching back restores that pane's draft and undo history, including unsaved form edits. Drafts, pull-request drafts, and commit messages stay with their workspace while the page remains open; save document changes before closing it.

Each branch reuses its existing workspace. The workspace server reuses existing Git worktrees or creates persistent worktrees under the repository's Git metadata in `dooc-worktrees`. Browser branches use separate persisted repository copies. Opening another branch does not stash or discard the original workspace's changes, and closing the page does not delete these workspaces.

When a remote is configured, choose **Fetch from origin** in the branch selector to refresh its branches. Select an `origin/…` branch and choose **Get branch** to create a local tracking branch. To update an existing branch, open it and choose **Pull** in the Git panel. This fast-forwards the branch from its matching branch on origin.

Open the branch dropdown and check **Auto commit** or **Auto push** in any branch row. Changing a checkbox keeps the current branch open. Select the branch name to switch. Both start off on the default branch. When the host identifies your personal working branch, both start on there. You can set them independently when creating another branch. The editor remembers your choices per branch in this browser. The gear opens **Branch settings**, including the project-wide **Auto pull** option. The editor uses the branch indicated by `origin/HEAD` as the default. If that information is unavailable, it looks for a local `main`, then `master`. When the default is unknown, auto commit is disabled. Auto pull is available only when the remote supports pulling.

- **Auto pull** checks the active branch when you save the settings with the option enabled and once a minute while the tab is visible. It requires a matching branch on origin, a clean working tree, and no pending edits, merge or open comparison. After a failure, pull that branch manually or save its settings again to resume automatic checks.
- **Auto commit** creates a local commit for the page or text file you just saved, including auto-saves. Its message is `Update <path>`. Other unstaged changes stay in the working tree. A staged change, pending merge or open comparison prevents an automatic commit. With auto commit off, choose **Commit** beside the active branch name to review changes, stage files and enter a message.
- **Auto push** sends a new commit to the remote when available. The commit menu also lets you choose **Commit only** or **Commit and push** for a single commit. With auto push off, choose **Push** beside the active branch name to send pending commits. The two icons stay visible while their respective automatic settings are off. Color highlights uncommitted changes and outgoing commits separately. Both commands remain available in the Git panel.

Choose **Delete** to select and confirm an unused local branch. Checked-out worktrees and saved browser workspaces stay protected. The editor refuses to force-delete unmerged work. Deleting a local branch leaves the branch on origin intact.

## Resolve branch conflicts

1. In the single-pane editor, open the branch that will receive the changes. Open the branch selector and choose **Merge** at the bottom. You can also highlight a branch with the arrow keys and press **Ctrl+Enter** to make it the target.
2. **Merge** immediately compares two branch tips. Check the incoming branch to the right of the arrow. For example, `main ← feature` brings committed changes from `feature` into `main`. Select the green and red line counts to inspect the diff, including files that merge cleanly. The initial comparison leaves files and the index untouched. Click the incoming branch to choose another one, repeat the check, or choose **Remove comparison** at the top to close the review. This keeps both branches.
3. Use the arrows around `1/103` to move through changes. Click the number to enter a position and press **Enter**, or choose a location from the list. The list shows up to ten rows at a time.
4. Use the filter to the right of the arrows to include **New**, **Conflict**, **Updated** or **Deleted**. Each conflict block counts as one location. Other changed files and fully resolved drafts each count as one. Filtering changes the total in the navigator. The line counts and the files included in the merge stay the same.
5. For a conflict, choose a branch above each block, select **Keep both**, or edit the result by hand. Each branch button shows the time of its latest commit in the recorded time zone. Undo works separately in each file.
6. A green **✓** appears when all conflicts are resolved, including any hidden by the filter. If changes are available, select **✓** to open **Merge and stage**. If the receiving branch already contains the incoming commits, the check mark has no action. You can also press **Ctrl+S** or **⌘S** in the conflict editor. Check both branch names before confirming. The editor stages all changes across the repository, including automatically merged files. Open **Git** to review and commit the merge.

Before applying a merge, save your drafts and commit or stash working changes. If either branch changes, check again. Resolution drafts stay in the current tab and are excluded from auto-save.

An ellipsis beside the line counts indicates a limited preview. The preview shares a 100,000-character limit across files. Each diff view shows at most the first 400 lines. The workspace server skips the patch when additions and deletions total more than 20,000 lines. Browser Git skips binary files and files larger than 1 MiB when calculating line counts and previews. These limits leave the file list and the merge itself intact.

The editor supports UTF-8 text conflicts up to 1 MiB per file and 4 MiB per review. Use Git for binary, modify/delete and other conflicts that have no editable text blocks.

## Git console

Open **Git** in the workspace sidebar. The header identifies the repository, branch and current commit. For a document that will go through review, open or create its source branch before editing. Use the sidebar to return to the document.

Choose **Diff only** to compare changed passages and their parent headings side by side, or **Diff in all** to browse changes in the complete document. **Generate diff viewer** compares the current commit with saved files. Both layouts let you switch between the preview and source. The download icon beside the branch name saves the offline review as `diff.html`. Save pending edits before generating a review. [Document comparison](dooc-docs/contents/md/diff.md)

1. Save your document. In **Changes**, expand a file under **Unstaged** to review its edits. Choose **+** to stage the file. Expanding a row shows its directory and change type.
2. Under **Staged**, inspect the exact changes going into the commit. A partially staged file appears in both lists. Choose **−** to unstage it and keep the working copy. The count beside the commit button includes staged files outside the path filter.
3. Enter a commit message. Choose **Commit and push** to publish to the current branch, or open its options and choose **Commit only**. In a local repository the button reads **Commit**. If the push fails, the local commit is kept and **Push** retries just the upload. For a conflict, resolve the file and choose **Mark resolved** before committing.

After a push, choose **Pull requests** to open the branch's existing PR. If several are open, choose the target branch from the matching requests. If none are open, enter a title and base branch for a new PR. **Create pull request** is also available in the header. A new PR starts ready for review. Select **Draft** to keep it in progress. The list can also show closed or merged requests and displays the review decision reported by a signed-in GitHub account.

While the console is visible, saved changes and Git operations update the display automatically. Returning to the tab or reconnecting checks the current state. The console also checks periodically for outside changes and fetches configured remotes in the background. Choose **Pull** to apply incoming commits to the working tree. A downward arrow beside the active branch also offers **Pull** when the remote branch has new changes. Pull requires a clean working tree and a fast-forward update.

Each PR shows its source and target branches. Select **PR head** to see its full commit ID. Expand a GitHub PR and open **Files changed** to review its patches. A refresh keeps your place in the same revision. In **Write a review**, choose **Comment**, **Approve**, or **Request changes** and submit the review for the displayed commit. **Merge pull request** asks you to confirm the commit, target branch and merge method. GitHub applies its permissions and branch protections. Use **Open in GitHub** for inline discussions, files without a patch, and provider-specific actions.

## Editing in the browser

Select **Open project** (the layers icon at the left of the editor header) in the editor toolbar. On the **Folder** tab, choose a working folder. If you already have projects in browser storage, select **Folder on this device** under **Open from** to browse your device. To use Git, select the repository folder that contains `.git`. The editor finds `dooc.yaml` and named manifests such as `handbook.dooc.yaml`, including in subfolders. It opens a single document immediately. If the folder contains several, select the document by its relative path.

Choose **Clone** to bring an HTTPS Git repository into an empty working folder, or **New** to create a starter document. Under **Save in**, choose **This device** or **Browser storage**. On your device, pick an empty folder. Edits save directly to that folder. In browser storage, new projects get an automatic name and clones use the repository name. Git fetch, pull and push are separate operations in the Git console. You can also open a folder synchronized by another application.

Choose **Browser storage** to keep the working folder in this browser and reopen it from **Folder → Open from**. This option also works in browsers without a device folder picker. Clearing site data deletes these files. Device folders require browser permission each time they are opened. Browser workspaces have a 128 MiB working limit including Git objects. The editor checks for external file changes before writing. For linked Git worktrees or symbolic links, open the folder through the workspace server with `dooc editor run ./handbook`.

Browser Git supports stage, unstage, diff, commit, fetch, fast-forward pull, push and GitHub pull requests. The browser uses a previously saved author or the repository's Git identity for commits. If neither is available, it uses `dooc <dooc@localhost>`. **Clone** accepts HTTPS repository URLs without embedded credentials. For remotes that require credentials or block browser requests, open the repository through the workspace server.

SSH remotes, stashes, and external formatting or lint commands require the workspace server. Plugins whose server capabilities are unavailable keep their source links in the browser editor.

On the workspace server, Git uses the system credential helper. GitHub pull-request operations use GitHub CLI (`gh auth login`), unless an origin plugin supplies another provider. Creating a PR requires a pushed commit. Pushes and merges run when you choose them in the console.

**Pull** requires a clean working tree in every workspace. Commit or stash pending changes first. Pull uses fast-forward and stops if the histories have diverged. Only the workspace server supports stashing.

## History

Open **Files → History** after opening a folder with `dooc editor run .` or connecting to a workspace server. Browser-only workspaces do not offer snapshots.

| Workspace               | A snapshot is                                     |
| ----------------------- | ------------------------------------------------- |
| Inside a Git repository | A commit of everything under the workspace folder |
| Not under Git           | A copy of the files under `.dooc/snapshots/`      |

Save pending editor changes before taking a snapshot. In a Git workspace, snapshot or commit pending changes before restoring. A restore replaces the workspace files and records the result as a new commit, preserving existing commits. Outside Git, restoring first saves a **Before restoring** snapshot of the current files.

Undo and redo inside the editor are separate from snapshots and cover recent typing.

## Editor presence

People editing separate copies of a workspace can see who is viewing or typing in the same document. Set the relay's shared access token in its environment under `DOOC_EDITOR_COLLAB_TOKEN`, then start it.

```sh
dooc editor-collab-server --client-origin http://localhost:3000
```

In **View settings → Editor presence**, enter the server URL, access token and your display name, then choose **Connect**. Participants using the same endpoint see each other on matching documents. The default endpoint is `ws://localhost:3001/presence`. A shared deployment can give each project an address such as `wss://collab.example/presence/handbook`. The token grants access to the relay, and each person chooses their display name.

The relay listens on `127.0.0.1:3001` by default. Set `--client-origin` to the editor's origin and repeat it for additional origins. Use `--client-origin null` for editors opened from a local HTML file. For remote access, expose the endpoint through a WebSocket-capable TLS proxy.

The local editor keeps the connection in memory for the open workspace. Reloading, switching workspaces or choosing **Leave room** ends a manual session. A network interruption reconnects automatically. After authentication, editors send a display name, a room-scoped document identifier and a viewing or editing status. The relay keeps only live connections and room membership. File saves and synchronization use the workspace's usual storage and protocol.

Use `dooc editor run --collab-url wss://collab.example/presence/handbook` to prefill the address. The editor waits for the user to connect. A hosting page can instead install the following hook before the editor starts. The editor calls it when a workspace opens. A complete response connects the user automatically. Partial settings prefill the dialog. The example expects the host to provide an authenticated, same-origin session endpoint.

```js
window.doocEditorCollab = async ({ id }) => {
    const response = await fetch("/session/editor-presence?workspace=" + encodeURIComponent(id));
    if (!response.ok) return;
    const { url, token, name } = await response.json();
    return { url, token, name };
};
```

The hook receives the local workspace ID and, when available, its label and manifest. The host chooses the project endpoint and supplies credentials at runtime. Only the server URL is included when building an editor with `--collab-url`.

## Edit together

```sh
dooc editor run --shared main
```

| Behaviour     | Detail                                                                   |
| ------------- | ------------------------------------------------------------------------ |
| Identity      | Each person enters a name once; it is not authentication                 |
| Snapshots     | Recorded only on the named branch, with every editor as `Co-authored-by` |
| Auto snapshot | Pending edits are saved as a snapshot a few minutes after the last edit  |
| Git           | Branch switching is hidden so everyone stays on the shared branch        |

TLS is available for the combined editor:

```sh
dooc editor run --shared main --tls-cert cert.pem --tls-key key.pem
```

`DOOC_TLS_CERT` and `DOOC_TLS_KEY` set the same files. The listener still binds to loopback; TLS does not expose it to other machines. Editing requests require a local host and the matching browser origin. The entered name identifies contributions and does not authenticate a remote connection.
