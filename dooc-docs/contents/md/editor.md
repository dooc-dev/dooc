Use `dooc editor run` to start the editor or `dooc reader run` to start the read-only reader. Open the URL printed in the terminal and choose a workspace. The default is `http://localhost:3000/`. To open the current folder, use `dooc editor run .` or `dooc reader run .`. Press **Ctrl+C** to stop the service.

## Find your place

The [screen layout](dooc-docs/contents/md/ux-layout.md) shows the sidebar, preview panes and source editor. The [sidebar](dooc-docs/contents/md/ux-sidebar.md) chooses content; the [editor header](dooc-docs/contents/md/ux-header.md) chooses the active context and provides validation, save and view controls.

| Area | Use it to |
| --- | --- |
| Document tree | Open pages and boards; add, rename, move and set icons |
| Preview pane | Read the rendered draft and follow its links |
| Source editor | Change the selected page, record or schema |
| Workspace tools | Edit dooc.yaml; browse Files, Library, Format, Subformats, Plugins and Git |

The editor header sits above the source editor. Its language control is on the left, workspace and branch selectors are in the center, and actions are on the right. The folder button opens a workspace for the active pane.

Workspace tools start at the top of their preview pane, without the extra document-reading inset above their tabs or toolbar. Apply this consistently to Files, Library, Format, Subformats, manifest settings, Git and Plugins in single and split panes. Preserve each tool's internal spacing and the normal document preview inset when returning to a page.

## Add buttons to an embedded editor

The host application can put its own actions below the editor's workspace tools. Give each button its SVG markup, a tooltip and a callback. For example, embed the editor in an iframe with an explicit `src` and add a button that returns to the host's projects page.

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

The card is also available as a Web Component. Call `defineEditorButtons()` from the same module to register `<dooc-editor-buttons>` in another document. Assign the same array to the element's `buttons` property and toggle its `collapsed` attribute to control the compact view.

## Edit and save a page

1. Select a page in the document tree. In split view, select the preview pane you want to work on first.
2. Edit its source. The preview follows the draft, and diagnostics identify problems in the content.
3. Use **Shift+Alt+F** to format and validate the page when you want to apply formatting.
4. Save with **Ctrl+S**, or leave **Auto save** on. Wait for the saved state before closing the page.

Errors never block saving a page. **Auto save** starts on and **Auto validate** starts off; both retain your choice. Validation checks a draft, saving writes source files, and [publishing](dooc-docs/contents/md/publishing.md) creates an output artifact.

Routine edits and successful saves do not show status messages. The save button indicates the current state; failed writes show an error so you can retry. Embedded file editors also show save notifications only when a write fails.

| Save state | Meaning | Action |
| --- | --- | --- |
| Saved · green | The write succeeded | Continue working |
| Pending · orange | Manual changes have not been saved | Save or enable Auto save |
| Failed · red | The write did not succeed | Read the error and retry after fixing its cause |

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
| Add a translation | Page language menu; see [Themes and languages](dooc-docs/contents/md/variants.md) |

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

Only split preview pages have a pane focus ring. When another editor or MCP client saves a file you are editing, your draft stays open. Choose **Save** to review a conflict.

### Files tree design

The workspace card's Files view uses compact IDE-style rows: one file-type icon, the basename, and consistent indentation. Folders start closed and sort before files at each level, with names sorted naturally. Remove the separate disclosure chevron and its empty gutter; clicking the folder row opens or closes it, and the folder icon shows the current state. Search reveals matching descendants, and clearing it restores the chosen open folders. Keep a visible keyboard focus and expose the expanded state on the folder button.

Use outline SVGs from the [official Lucide repository](https://github.com/lucide-icons/lucide), pinned to commit `9cb3934c3628dfe3fbb34bc4c12209b2cee3a49f`, for common source, configuration, document and media formats and all Files toolbar actions. Render every icon in the same muted gray, at 16 pixels with a shared 24-unit viewBox, 1.5-unit stroke, rounded caps and joins, and no fill. File categories use distinct outlines rather than colored logos. Search, history, refresh and path copying share this treatment; refresh rotates its own icon while loading. Bundle only the selected paths with their upstream license notices, so the tree works offline. Unrecognized extensions use the generic file icon. Icons are decorative; filenames and button labels remain accessible. The removal dialog uses the sidebar’s branch lines and a link/file switch.

Keep search, file sizes, path copying, file opening, selection, drag moves, history, refresh, and each pane's workspace state. Copy actions appear on hover or keyboard focus and remain visible on touch screens. Reuse the shared Files renderer and existing theme colors; compact and split panes must retain usable names without horizontal overflow. Hide the size column in narrow panes and wrap search onto its own toolbar row in very narrow panes, using the pane's width rather than the browser's width. Verification covers folder toggling and focus, icon selection, directory ordering, search through closed folders, selection, refresh, and light/dark and narrow layouts.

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
