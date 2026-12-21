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

In the editor header, select a branch name to open it. The list stays open after you choose a branch, and keeps its size and rows while the branch loads, so you can move on to another one. Press **Escape** or click outside to close it. When the open page also exists on the other branch, the preview and the source keep their scroll positions and only the differing parts change. A long branch name widens the selector before it is shortened. Each row has a branch name and two checkboxes. The default branch always appears first. The gear opens branch settings. Longer lists scroll after seven rows, keeping **Create**, **Merge**, **PR** and **Delete** at the bottom. Hover over a shortened name to see it in full. Historical workspaces show their version number. The active pane's label is underlined. Branch names keep their usual text color when files change.

On the default branch, **Version** shows the document version, for example `0.4.1`. On other branches it shows the version at the common ancestor with the default branch followed by `+`, even on a new branch (`0.4.1+`). Working commits leave this number unchanged. Integrating newer default branch changes updates the base. The plus sign is only a display marker.

A branch must contain the selected manifest at the same repository path. Unavailable branches remain visible in red with an information icon; hover or keyboard focus explains why they cannot be selected. **Create** is disabled until the manifest is committed in `HEAD`. Enter a valid Git branch name in its dialog to create a branch from the latest commit. Unsaved edits stay in the original workspace.

Choose **View settings → Split view** to show two branch selectors in preview-pane order. Choosing a branch in either selector affects only its pane; clicking a preview pane makes its navigation and editing context active. Switching back restores that pane's draft and undo history, including unsaved form edits. Drafts, pull-request drafts, and commit messages stay with their workspace while the page remains open; save document changes before closing it.

Each branch reuses its existing workspace. The workspace server reuses existing Git worktrees or creates persistent worktrees under the repository's Git metadata in `dooc-worktrees`. Browser branches use separate persisted repository copies. Opening another branch does not stash or discard the original workspace's changes, and closing the page does not delete these workspaces.

When a remote is configured, choose **Fetch from origin** in the branch selector to refresh its branches. Select an `origin/…` branch and choose **Get branch** to create a local tracking branch. To update an existing branch, open it and choose **Pull** in the Git panel. This fast-forwards the branch from its matching branch on origin.

Open the branch dropdown and check **Auto commit** or **Auto push** in any branch row. Changing a checkbox keeps the current branch open. Select the branch name to switch. Both start off on the default branch. When the host identifies your personal working branch, both start on there. You can set them independently when creating another branch. The editor remembers your choices per branch in this browser. The gear opens **Branch settings**, including the project-wide **Auto pull** option. The editor uses the branch indicated by `origin/HEAD` as the default. If that information is unavailable, it looks for a local `main`, then `master`. When the default is unknown, auto commit is disabled. Auto pull is available only when the remote supports pulling.

- **Auto pull** checks the active branch when you save the settings with the option enabled and once a minute while the tab is visible. It requires a matching branch on origin, a clean working tree, and no pending edits, merge or open comparison. After a failure, pull that branch manually or save its settings again to resume automatic checks.
- **Auto commit** creates a local commit for the page or text file you just saved, including auto-saves. Its message is `Update <path>`. Other unstaged changes stay in the working tree. A staged change, pending merge or open comparison prevents an automatic commit.
- **Auto push** sends a new commit to the remote when available. With auto push off, choose **Push** beside the active branch name to send your local commits.

Beside the active branch name, **Commit** turns amber when you have changes to commit. **Push** turns blue when you have local commits to publish or the branch is waiting for its first push. Both can be highlighted at once.

With **Auto commit** off, choose **Commit** and start typing a message immediately. The editor saves the current page and checks Git in the background. When the confirmation button becomes available, check the branch and scope. If you staged changes, only those changes go into the commit. Otherwise, the commit includes all saved changes in the repository, including new files. A pending merge uses the prepared index. To review the diff or select files first, open **Git** in the sidebar.

If you haven't started typing, the editor selects a suggested message. Leave the field blank to use that suggestion. Press **Enter** to confirm, **Shift+Enter** for a new line or **Escape** to cancel. Canceling leaves the page saved. With **Auto push** on, the confirmation button reads **Commit and push**. The Git panel also lets you choose **Commit only** or **Commit and push** for a single commit.

You can keep editing, open another page or switch branches while a command runs. During a commit or push, a ring rotates around the stationary icon. The ring stays still if you prefer reduced motion.

The gray row follows the cursor. A tinted row and a thin line beside its number mark additions, edits and deletion boundaries since the latest local commit. They clear as soon as you commit the changes, even before you push. Unstaged changes and edits made after staging stay marked. To hide the markers, turn off **Show Git changes** in the editor settings.

The editor hides these markers while **Auto commit** is on for the active branch. Turning it off or switching to a branch with manual commits restores your **Show Git changes** setting. You can always review changes in **Git** in the sidebar.

Choose **Delete** to select and confirm an unused local branch. Checked-out worktrees and saved browser workspaces stay protected. The editor refuses to force-delete unmerged work. Deleting a local branch leaves the branch on origin intact.

## Resolve branch conflicts

1. In the single-pane editor, open the branch that will receive the changes. Open the branch selector and choose **Merge** at the bottom. You can also highlight a branch with the arrow keys and press **Ctrl+Enter** to make it the target.
2. **Merge** immediately compares two branch tips. Check the incoming branch to the right of the arrow. For example, `main ← feature` brings committed changes from `feature` into `main`. Select the green and red line counts to inspect the diff, including files that merge cleanly. The initial comparison leaves files and the index untouched. Click the incoming branch to choose another one or to repeat the check. Select the **×** beside it to close the review. This keeps both branches.
3. Use the arrows around `1/103` to move through changes. Click the number to enter a position and press **Enter**, or choose a location from the list. The list shows up to ten rows at a time.
4. Select the position number to list every location. Below the list, choose whether to include **New**, **Conflict**, **Updated** or **Deleted**. Each conflict block counts as one location. Other changed files and fully resolved drafts each count as one. Filtering changes the total in the navigator. The line counts and the files included in the merge stay the same.
5. For a conflict, choose a branch in the bar at the top left of the review, select **Keep both** there, or edit the result by hand. The bar acts on the conflict at the cursor. Choosing a side moves on to the next conflict, or to the next file once the current one is resolved. Hover a branch button to see the time of its latest commit in the recorded time zone. The arrow beside the choices takes the decision of the change on display back: a file becomes undecided, and a resolved file gets its conflict markers again. In the conflict editor, **Ctrl+Z** or **⌘Z** undoes edits in that file.
6. Resolve all conflicts, including any hidden by the filter. When the merge is ready, the header shows two crossed green lines ending in a right-pointing arrow above a hollow circle. Select this icon to open **Merge and stage**, or press **Ctrl+S** or **⌘S** in the conflict editor. A green **✓** indicates there are no unresolved conflicts and no merge action available, for example when the receiving branch already contains the incoming commits. Check both branch names before confirming. The editor stages all changes across the repository, including automatically merged files. Open **Git** to review and commit the merge.

Open **Overview** or select the green and red line counts to see **Incoming commits**. This list shows commits the receiving branch does not yet contain, newest first. Expand a commit to see its changed files and open a file to read the patch. Each patch compares the commit with its first parent. **Show more commits** loads another 30 entries. Reading a patch leaves your merge decisions unchanged.

Before applying a merge, save your drafts and commit or stash working changes. If either branch changes, check again. Resolution drafts stay in the current tab and are excluded from auto-save.

An ellipsis beside the line counts indicates a limited preview. The preview shares a 100,000-character limit across files. Each diff view shows at most the first 400 lines. The workspace server skips the patch when additions and deletions total more than 20,000 lines. Browser Git skips binary files and files larger than 1 MiB when calculating line counts and previews. These limits leave the file list and the merge itself intact.

The editor supports UTF-8 text conflicts up to 1 MiB per file and 4 MiB per review. Use Git for binary, modify/delete and other conflicts that have no editable text blocks.

## Pull requests in the header

Use the single-pane editor to review incoming pull requests. Steps 3 and 4 cover workspaces that can compare branches locally. In other workspaces, selecting a request opens it in [**Git → Pull requests**](dooc-docs/contents/md/workspaces.md#git-console). The editor expands **Files changed** when available and offers the review actions and merge methods the provider supports.

1. Open the branch you worked on. Select the pull-request icon beside the branch name. It lists the branches you can request a merge into, the default branch first. A target that already has a request from this branch shows its number and title, and choosing it brings that request up to date. When the branch has several commits to request, a second list follows: its first row, **Latest**, is the normal choice, and an earlier commit publishes the branch only up to that commit. The editor saves the page, commits pending changes (for **Latest**), pushes the branch and opens a request into the target. Its title is the branch name. You can also highlight a target in the branch selector and choose **PR** at the bottom, or press **Shift+Enter**. Workspaces kept in the browser always request the latest commit.

   The pull-request button shows two crossed lines ending in a right arrow and a hollow circle. While a request opens or updates, a ring spins around the icon just as it does for **Push**. With reduced motion enabled, the ring stays still and the icon changes color.

   An earlier commit moves only the published branch. A later push, including an automatic one, publishes the rest and the request follows it.

   To show these header buttons as words instead of icons, open the editor settings and select **Git buttons as text**.
2. A branch with open requests targeting it shows `+N` in the **PR** column, the last one of the selector. Select the count to list those requests, then choose one; the editor opens the target branch first when another branch is open. The `+N` beside the open branch name lists the same requests.
3. The request opens as a comparison, with its number beside the incoming branch. Step through the changes with the arrows. Decide each one in the bar at the top left of the review: **Take** or **Skip** for a changed file, and the target branch, the incoming branch or **Keep both** for a conflict. Nothing is chosen in advance. The bar is in place as soon as you choose the request, while its comparison is still loading, and all of its buttons have one size. Each choice opens the next undecided change. When none is left, the review ends on an overview that lists every change with its decision (**Take**, **Skip** or **Resolved**), and the same place offers **Merge and push**, so selecting the first button repeatedly completes the merge. The merge is offered on the overview only, where it is always shown: while a conflict or an undecided file remains it cannot be selected and its tooltip says what is missing. **Overview**, at the right end of the bar, opens it at any time, and so does a decision on the last change. Selecting the button that is already chosen keeps the choice and moves on to the next change. The choices stay in the bar after you choose: the chosen one is highlighted, and on a resolved conflict you can choose another side, which rewrites the file from the comparison with your choices and drops edits made by hand in that file. Select a row of the overview to return to that change and decide again. The arrow at the right of a row takes that decision back without leaving the overview: a file becomes undecided, and a resolved file gets its conflict markers again. A skipped file keeps the target's version. Changes are shown as the text of the file, with added and removed lines marked, without Git headers. While the merge is applied, the bar names the running step: merging, committing, pushing. Afterwards only the files that the merge changed are shown again. The header reads, from the left: the file on display, the request number, the target branch, the incoming branch with a button that ends the comparison, the size of the change, the position and the merge button. While a comparison is open, the commit, push, pull and pull-request shortcuts are hidden. When the change on display belongs to a page of the document, the preview opens that page. Resolve conflict blocks as in a branch merge.
4. Select the green merge arrow in the header to accept everything that is still checked. The message is optional. A blank message becomes `Merge pull request #N from <branch>`. The editor merges, commits and pushes the target branch, and the provider marks the request as merged.

A skipped file counts as merged: merging the same branch again leaves it out. The target branch needs a clean working tree. If the push is rejected, for example by branch protection, the merge commit stays local and **Push** retries it. Requests from forks, reviews and closed requests remain in the Git console.

## Git console

Open **Git** in the workspace sidebar. The header identifies the repository, branch and current commit. For a document that will go through review, open or create its source branch before editing. Use the sidebar to return to the document.

Choose **Diff only** to compare changed passages and their parent headings side by side, or **Diff in all** to browse changes in the complete document. **Generate diff viewer** compares the current commit with saved files. Both layouts let you switch between the preview and source. The download icon beside the branch name saves the offline review as `diff.html`. Save pending edits before generating a review. [Document comparison](dooc-docs/contents/md/diff.md)

1. Save your document. In **Changes**, expand a file under **Unstaged** to review its edits. Choose **+** to stage the file. Expanding a row shows its directory and change type.
2. Under **Staged**, inspect the exact changes going into the commit. A partially staged file appears in both lists. Choose **−** to unstage it and keep the working copy. The count beside the commit button includes staged files outside the path filter.
3. Enter a commit message, or leave it blank to use the suggested `Update <path>`. Choose **Commit and push** to publish to the current branch, or open its options and choose **Commit only**. In a local repository the button reads **Commit**. If the push fails, the local commit is kept and **Push** retries just the upload. For a conflict, resolve the file and choose **Mark resolved** before committing.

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
