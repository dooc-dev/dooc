Use `dooc editor run` to start the editor or `dooc reader run` to start the read-only reader. Open the URL printed in the terminal and choose a workspace. The default is `http://localhost:3000/`. To open the current folder, use `dooc editor run .` or `dooc reader run .`. Press **Ctrl+C** to stop the service.

## Find your place

The [screen layout](dooc-docs/contents/md/ux-layout.md) shows the sidebar, preview panes and source editor. Use the [sidebar](dooc-docs/contents/md/ux-sidebar.md) to choose a page and language. The [editor header](dooc-docs/contents/md/ux-header.md) shows the active workspace and branch and provides access to view settings.

| Area | Use it to |
| --- | --- |
| Document tree | Open pages and boards; add, rename, move and set icons |
| Preview pane | Read the rendered draft and follow its links |
| Source editor | Change the selected page, record or schema |
| Workspace tools | Edit dooc.yaml; browse Files, Library, Format, Subformats, Plugins and Git |

Select **Open project** (the layers icon at the left of the editor header) to create, open or clone a project for the active pane. Use the center selector to switch branches or start a merge. Press **Shift+Alt+F** to format and validate a page or editable source file. The header shows **Save** only when **Auto save** is off.

Workspace tools open at the top of the active preview pane. In split view, you can keep a document visible in the other pane.

## Add buttons to an embedded editor or reader

The host application can add actions at the bottom of either sidebar. The row stays hidden until the host supplies buttons. Give each button its SVG markup, a tooltip and a callback. For example, embed the editor in an iframe with an explicit `src` and add a button that returns to the host's projects page.

```html
<iframe id="editor" src="https://docs.example.com/" title="Document editor"></iframe>
```

```js
import { connectEditorButtons } from "@dooc-dev/dooc/editor-buttons";

const connection = connectEditorButtons(document.getElementById("editor"), [{
    icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7" fill="none" stroke="#738499" stroke-width="2"/></svg>',
    tooltip: "Back to projects",
    size: "1:1",
    action: () => location.assign("/projects"),
}]);
```

Callbacks run in the host page. The connection also works across origins and restores the buttons when the editor reloads. Call `connection.setButtons(buttons)` to replace the row, `connection.setButtons([])` to clear it, and `connection.disconnect()` when removing the iframe.

| Button size | Width in the expanded card |
| --- | --- |
| `1:1` (default) | One square cell |
| `1:N`, for example `1:3` | N cells, where N is a positive integer |
| `1:inf` | A share of the remaining width, with a one-cell minimum |

The row stays one cell high. Scroll horizontally, use the mouse wheel, or tab between buttons when they overflow. In the collapsed sidebar, the first button stays visible and works directly. Hover over it or focus it with the keyboard to slide the card open. On a touch screen, opening the sidebar exposes the full row.

To combine choices in one sidebar button, give each item a `choice` object with a `group`, a `label` and a boolean `selected`. For example, use `{ group: "Workspace", label: "Design", selected: true }`. The button shows the first two groups' current icons and names. Selecting a different item calls its host action. Each group has its own dropdown. Provide `choice.openLabel` and an `onOpen` callback on the button to show an independent open action at the end of the row. Supply groups in parent-first order and put any Add action last in its group. When the account changes, call `setButtons` with the new account and only its workspace choices. Keep credentials and permission checks in the host.

The card is also available as a Web Component. Call `defineEditorButtons()` from the same module to register `<dooc-editor-buttons>` in another document. Assign the same array to the element's `buttons` property and toggle its `collapsed` attribute to control the compact view.

For an interactive panel, insert `<dooc-sidebar-popover>` before `#nav-status` in `#sidebar-content`. Both Reader and Editor register it. In another document call `defineSidebarPopover()` from `@dooc-dev/dooc/editor-buttons`.

```html
<dooc-sidebar-popover>
  <button slot="trigger" type="button">Project</button>
  <project-picker></project-picker>
</dooc-sidebar-popover>
```

The default slot accepts live DOM, including a custom element or an iframe. Use `show()`, `close()`, the `open` property and the `toggle` event to control it. Set `--dooc-popover-width` or style `::part(panel)`. Only trusted code in the document can mount DOM. The cross-origin button channel accepts no markup.


## Review changes in a hosted workspace

When the host provides a Git origin, dooc manages the working tree and local commits. Push sends the commits to the host, which checks your permissions and the current branch tip. If a push stops partway through, retry it to send the remaining commits.

In the single-pane editor, open the branch list and choose the count next to the target branch, such as **+1** next to **main**. Select a pull request. The editor switches to its target branch if needed.

The [comparison](dooc-docs/contents/md/workspaces.md#pull-requests-in-the-header) opens in the source pane beside your document. Use the arrows to move between files or choose **Overview** to see the file list and any component the host adds. Choose **Merge pull request** from the overview or the header. Select the method in the confirmation dialog and check the commit and target branch. Close the comparison to return to your draft.

### Open a specific pull request from the host

Open the target branch in a single editor pane. The editor passed to the workspace's `mounted` callback exposes `await editor.openPullRequest(number)`. Pass the positive PR number selected in the host. The editor looks it up among open requests into the active branch and starts the same comparison as the branch picker. If the request was closed, retargeted or cannot be loaded, handle the rejection by refreshing the list. Opening a comparison keeps the merge decision with the reviewer.

## Add a Web Component to Overview

A trusted workspace can set `pullRequestOverview` before opening a PR. The editor calls it once per comparison. Return a new Web Component for the area between the request details and the changed files. Without this callback the editor shows only the request details.

```ts
import type { PullRequestOverview } from "@dooc-dev/dooc/pull-request-merge";

class ReleaseChecklist extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
    }
}
customElements.define("release-checklist", ReleaseChecklist);

const overview: PullRequestOverview = ({ pullRequest, signal, setStatus }) => {
    const view = document.createElement("release-checklist");
    const done = document.createElement("button");
    done.textContent = `Check release notes for #${pullRequest.number}`;
    setStatus({ blockMerge: "Review the release notes" });
    done.addEventListener("click", () => setStatus({}), { signal });
    view.shadowRoot!.append(done);
    return view;
};
connection.pullRequestOverview = overview;
```

The context supplies a read-only PR snapshot and the workspace ID. Use `isCurrent()` before actions and `signal` to stop work when the comparison ends. Call `setStatus({ dirty, blockMerge })` to replace the current status. A dirty component prompts before discarding edits. A nonempty reason disables the comparison's merge buttons. Enforce merge policy again in the provider.

The title bar shows the request title and a button to copy the full head commit ID. Append controls to `header` beside the title or to `changesHeader` beside the file count. Both slots live for one comparison. Inside a shadow root, add `controlStyles` to a style element for the editor's compact checkboxes, `.dooc-compose` input frame and `.dooc-primary` button colors.

Use `completeLocations("/guide")` to search loaded changed files. Pass a path to `completeLocations("@L3-L5", path)` to find a range on one side of the patch. Omit the path for the current file. Keep the optional preview text local. Pass the chosen location to `showFile` to highlight the range. Return a button from `fileAction({ path, page })` to place it next to the file in Overview.

For paged patches the element can implement `gutter({ path, page, line, side })` to return a control for each file and line. Call `refreshGutter()` to redraw these controls. Use `showOverview()` or `await showFile({ path, line, side })` to navigate within the same comparison.

## Supply a pull request merge operation

A trusted host can set `pullRequestMerge` on each workspace connection before handing the connection to the editor. The workspace still supplies the PR list through its Git client. The editor owns the review controls and confirmation. The host chooses the available methods, checks permissions and performs the write. Without a provider the editor offers a [direct merge](dooc-docs/contents/md/workspaces.md#merge-the-open-branch-directly) instead.

For example, the following host delegates a whole-request merge to an existing authenticated service. Supply the connection and the service function for the same repository.

```ts
import type { PullRequestMergeProvider } from "@dooc-dev/dooc/pull-request-merge";

const provider: PullRequestMergeProvider = {
    methods: ["squash", "merge"],
    async merge({ pullRequest, method }) {
        await mergeReviewedRequest({
            number: pullRequest.number,
            base: pullRequest.base,
            baseCommit: pullRequest.baseCommit,
            headCommit: pullRequest.headCommit,
            method,
        });
    },
};

connection.pullRequestMerge = provider;
```

Check the current PR, base and head commits, selected method and access rights at the write. Reject with an error if any check fails. The editor retains the comparison and decisions for retry. Resolve only after the merge succeeds. Refresh the host's remote refs without replacing local drafts. The editor then uses the workspace's normal pull operation to [update a clean target branch](dooc-docs/contents/md/workspaces.md#pull-requests-in-the-header). An empty `methods` array makes the connection review-only. Removing the provider restores the workspace defaults for future comparisons.

| Provider property | What it controls |
| --- | --- |
| `methods` | Method names in display order. The first is initially selected. |
| `allowSkip` | Show **Skip** when the host can keep the target version of each path in `skip`. |
| `commitMessage` | Show an optional commit message field and pass its value or the suggested message in `message`. |
| `compare(pullRequest)` | Supply a complete `BranchConflicts` comparison with `incoming` equal to `pullRequest.headCommit`. The editor uses its ordinary conflict controls. Without this callback the editor reads paged patches through `prFiles`. |
| `merge(input)` | Receive the reviewed `pullRequest`, chosen `method`, skipped paths, resolved files in `resolutions` as `{ path, text }`, and optional `message`. An empty list of skipped paths includes all files. |

To use the same confirmation outside the editor, import `definePullRequestMerge` from the same module and set the Web Component's `options` property. Call `confirm()` on the detached element. It opens a dialog, returns `false` on cancellation and returns `true` after the provider completes. Handle rejections in the host.

```ts
import { definePullRequestMerge } from "@dooc-dev/dooc/pull-request-merge";

definePullRequestMerge();
const confirmation = document.createElement("dooc-pull-request-merge");
confirmation.options = { pullRequest, provider };
await confirmation.confirm();
```

## Edit and save a page

1. Select a page in the document tree. In split view, select the preview pane you want to work on first.
2. Edit its source. The preview follows the draft, and diagnostics identify problems in the content.
3. Use **Shift+Alt+F** to format and validate the page when you want to apply formatting.
4. Leave **Auto save** on to save as you edit. To save immediately, press **Ctrl+S**.

With **Auto save** off, choose **Save** or press **Ctrl+S** (**Cmd+S** on macOS) in the page editor. This saves pending text file edits in the active workspace, including changes you made inside embedded files. If you edited only an embedded file, the page itself stays untouched.

You can keep editing while a save is in progress. Choose **Save** again to write your newer changes after the first save finishes.

Errors never block saving a page. **Auto save** starts on and **Auto validate** starts off; both retain your choice. Validation checks a draft, saving writes source files, and [publishing](dooc-docs/contents/md/publishing.md) creates an output artifact.

Routine edits and successful saves do not show status messages. In manual mode, the save button indicates the current state. Failed writes show an error in either mode so you can retry. Embedded file editors also show save notifications only when a write fails.

| Save state | Meaning | Action |
| --- | --- | --- |
| Unsaved changes | The draft has changed | Save or enable Auto save |
| Saving | A write is in progress | Wait for the result |
| Saved | The write succeeded | Continue working |
| Save failed | The write did not succeed | Read the error and retry after fixing its cause |

## Organize content

Tree edits rewrite `dooc.yaml`; hand edits to the manifest appear in the tree. Renaming a file updates references to it.

| Task | Where |
| --- | --- |
| Add or move a page | Document tree |
| Upload or reorganize source files | Files |
| Copy a path for an embed | Files; see [File embeds](dooc-docs/contents/md/embeds.md) |
| Search pages and files | **Ctrl+F** |
| Find blocks, terms and their uses | Library |
| Edit a record or its schema | Subformats; see [Structured records](dooc-docs/contents/md/subformats.md) |
| Add a translation | Open the globe in the left sidebar and select **+**. See [Themes and languages](dooc-docs/contents/md/variants.md) |

### Add files and reuse existing sources

Drag files onto the workspace card at the lower left, or open **Files** and choose **Add files**. The review lists the files already in the project and the new files to place. Set a destination for the batch and, if needed, enter a different folder beside an individual file. Dropping onto a folder in Files starts with that folder selected.

Use **Default upload folder** in Files to register a project-relative path ahead of time. The project root is the initial destination. New folders are created when you confirm an import that needs them. If a device file matches an accessible project file by name and contents, the editor uses its existing path. When several paths match, choose the one you want.

Under **+ → Markdown**, choose **New** to enter a title and project-relative file path, or **Import** to choose a `.md` or `.markdown` file from your device. The root and child add buttons use the same menu. Confirm the destination folder for a new copy. The editor opens the imported page. Choosing the same file again opens its existing page.

You can also drag Markdown onto the document tree. As you drag, a temporary page row opens a space in the tree at the drop position. If the browser hides the filename during a device drag, the preview reads **Markdown page**. Hover near the top or bottom of a row to place a sibling, in the middle to preview an indented child, or over the final **+** to append at the root. Drop to keep that placement, or move out of the tree to clear the preview. Dragging an existing page moves its children with it. Direct Markdown drops use the default upload folder automatically and ask you to choose a path if several existing copies match.

Drop a Markdown file or a Markdown page from the sidebar into the source editor to insert a link at the pointer, or onto its preview to insert at that pane's cursor. A link opens the page if it has a sidebar entry, or the project file preview otherwise. Other file types use their usual embeds. Drop an SVG on a page or site icon to use it. Click the icon to search project SVGs by path, preview them, or choose a file from your device.

### Remove sidebar entries and files

Open **Delete doc** on a sidebar row to see its page tree. The top checkbox selects all pages. A branch checkbox selects its descendants, and each page can be selected individually. A dash marks a partial selection. Retained children move to their nearest surviving parent.

Use the link icon to remove a sidebar reference and keep its files. Body links to a retained Markdown file open its file preview, including links to headings. The adjacent file icon also deletes eligible source files. The top pair sets the mode for the whole tree. Each row can override it. Pages with multiple sources let you select individual files.

Choose **Delete** to review the counts. Expand each row to see the files selected for deletion, which of them differ from their committed Git HEAD version, and the sidebar references being removed while their files are kept. Each file is counted once. Untracked files can appear in the deletion list and have no committed version to compare. The review also lists surviving pages whose links will break. **Back** preserves your selection. **Delete** in the confirmation dialog applies it.

For a JSON review, send `id`, `selected` (page IDs), `files` (paths), the tree's structural `revision`, and `preview: true` to `POST /api/delete`. The response includes `revision`, `confirmation`, and `summary`. The groups `files`, `files.uncommittedChanges`, and `referencedBy` contain `count` and `paths`. The `references` group contains `count` and `entries` with each page's ID, title, and route. To apply, send the same selection with the returned revision and confirmation and omit `preview`. The result includes the applied summary.

When another editor or MCP client changes a file you are editing, your draft stays open. Press **Ctrl+S** to review the differences. In manual mode you can also select **Save**.

### Files tree design

In **Files**, select a folder row to expand or close it. The folder icon shows its state. Folders start closed and appear before files at each level. Search reveals matching descendants. Clearing the query restores the folders you had open.

Hover over a row or focus it with the keyboard to copy its path. On touch screens the copy action stays visible. The refresh icon rotates while the list updates. Each preview pane remembers its own Files view.

In narrow panes, the size column disappears and the search field can move to a separate row. Widen the pane to see file sizes again.

The tree and toolbar use [Lucide outline icons](https://github.com/lucide-icons/lucide/tree/9cb3934c3628dfe3fbb34bc4c12209b2cee3a49f) bundled with their license notices for offline use. Unknown extensions use the generic file icon.

## Adjust the view

Select a pane and use **Preview theme** in the sidebar to choose Auto, Light or Dark. The sidebar follows the selected pane. **Reader font** changes the reading font. The editor header settings include **Editor theme** and **Editor font** for the source editor. Font choices stay with the browser tab.

Choose **Download page** to open a floating card. The current page and its children start checked. Save your edits, choose the pages, then click **HTML** or **dooc ZIP** beside **Cancel**. The clicked icon spins while it prepares those pages. You can change the selection, start the other format, or keep working in the editor. The card stays open after saving. Drag its title to move it or its lower-right corner to resize it.

An HTML export with one checked page opens in a compact reading view. With two or more checked pages, it opens in the regular offline Reader with a sidebar. A selected branch opens at its root. Separate branches open on a table of contents in sidebar order. A dooc ZIP contains the new `dooc.yaml`, source files and local dependencies.

The outline stays compact in narrow and split panes. Use the arrow beside a heading to fold its section, including lower-level headings and their content, up to the next heading at the same or a higher level. Source-editor heading arrows use the same hierarchy. Selecting a folded heading in the outline reveals it.

The [editor header](dooc-docs/contents/md/ux-header.md) also controls split view, line wrapping, source mapping and Git change markers. Record pages offer a form or their YAML, JSON or TOML source; schemas offer a field builder or JSON source.

## Keep changes safe

A file changed outside the editor is reloaded. If both the editor and the file changed, choose which edits to keep. Leaving an unsaved record or schema form prompts before discarding its changes.

Drafts and undo history are not a backup. Save source changes before closing the page, and use [History](dooc-docs/contents/md/workspaces.md#history) or Git for durable checkpoints.

## Continue with a specific task

| Task | Guide |
| --- | --- |
| Compare branches or open another workspace | [Workspaces and branches](dooc-docs/contents/md/workspaces.md) |
| Edit in browser storage or share an editing session | [Workspace storage and collaboration](dooc-docs/contents/md/workspaces.md) |
| Configure formatters and linters | [Code tools](dooc-docs/contents/md/code-tools.md) |
| Change preview or source-editor settings | [Editor header](dooc-docs/contents/md/ux-header.md) |
| Run client and workspace services independently | [Application hosting](dooc-docs/contents/md/runtimes.md) |
