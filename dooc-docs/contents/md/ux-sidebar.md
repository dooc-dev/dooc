The sidebar chooses what to open and which workspace tools to use. The document tree follows `document.children` in `dooc.yaml`; its selected page appears in the active preview pane.

Use the globe above **Version** to choose the page language. Search by name or three-letter code. The live reader lists the current chapter’s translations and marks the active language with a check. As you scroll, the list follows the chapter in view. The globe disappears when only one language is available. In the editor, you can also select **+** to add a translation.

The other controls set the preview theme, reader font and page layout. In a split editor, select a pane first to change its preview settings. The sidebar and its menus follow the selected pane’s theme.

In editors with WebMCP enabled, open the **MCP connection** menu next to **Page layout**. Choosing **On** or **Off** applies the change and closes the menu. Choosing **Relay** shows the connection settings in the menu. See [Web MCP connections](dooc-docs/contents/md/web-mcp.md). The version field stays blank until the version is available. A single published version remains visible as a read-only value. See [Reader selection](dooc-docs/contents/md/version.md#reader-selection).

When the sidebar is collapsed, hover over the language icon to reveal the other controls in a row. On pages without a language selector, hover over the theme icon. You can also focus the first control with the keyboard or tap it on a touch screen. The row stays open while you use a menu. Tap outside the row to close it.

Select **Page layout** beside **Aa** to see the three reading modes. The button keeps the same icon and stays highlighted while its menu is open. **Joined pages** shows neighboring pages in tree order, with a line and space between chapters. **Joined pages (compact)** reduces the gap and marks each boundary with a short inward stroke at either edge of the text. **Single page** shows the selected page on its own. The menu marks the active mode and the browser remembers your choice. Joined pages is the default. If a neighboring page fails to load, its title stays available as a link. Loading resumes automatically while the page is in view.

When you open or reload a document, the sidebar becomes available while a loading card stays in the reading pane. The chapter title and formatted text replace the card together. Embedded files and diagrams keep their own space, with a soft white shimmer moving from the upper right to the lower left until the preview is ready. When a card or embedded file above you finishes loading, the paragraph you are reading stays in place. The cards stay still when reduced motion is enabled.

Scrolling into another chapter turns the page. During a fast scroll, unloaded chapters keep their cards and the sidebar selection follows the chapter passing through the reading pane. When you slow down, the chapter in view loads first. Its address, page controls and editor follow. If the chapter is inside a closed branch, the sidebar selects its nearest visible parent until you open the branch. Closing the entire tree moves the selection to the site title. Reloading or switching to Single page keeps the current chapter. The editor brings the corresponding source line into view, and scrolling back restores an unsaved draft with its undo history.

A symbol to the left of a page icon flags an issue on that page. Two crossed red lines ending in an arrow and a hollow circle mark a merge conflict. A broken chain marks a reference error, and an exclamation mark indicates a validation error. A solid dot (●) means several kinds of issues are present. On nested pages the symbol sits on the line from the parent.

The symbol to the right of the branch arrow summarizes issues in all subpages, even when the branch is open. The summary beside the document title covers the whole tree below it. Hover over the symbol or focus the control with the keyboard to see counts by kind. Clicking the symbol or the arrow expands or collapses the branch. In the collapsed sidebar, the page's own symbol stays on the left and its subpage summary appears on the right.

**Files** shows reference and validation errors. Use the [conflict editor](dooc-docs/contents/md/workspaces.md#resolve-branch-conflicts) to find conflicts in files outside the page tree. Manifest errors appear beside **dooc.yaml**. In the source editor, the affected line numbers change color as the checks update.

Selecting a page highlights it immediately while its content loads. You can open or close branches and select another page during loading; the last selection wins. Reader navigation preserves the sidebar and its open branches. Branches and the sidebar expand and collapse smoothly, with movement disabled when reduced motion is requested.

Drag the sidebar divider to change its width. Parent pages and siblings in open branches keep their rows and icon heights as indentation tightens and long titles shorten. Collapsing the sidebar aligns the same icons in one column.

In the collapsed sidebar, hovering over a row or control shows its full title immediately to the right. The title disappears as soon as the pointer leaves that item. Click a page icon once to expand the sidebar, or double-click it to open its page while the sidebar stays collapsed. Double-click the site icon to open the root page. On a touch screen, tap a page icon to expand the sidebar immediately.

Hover, keyboard focus and current-page selection use one continuous row background, including the branch toggle and trailing space. The link and toggle do not paint separate backgrounds with different heights or corners. Keep the existing row spacing, indentation and theme colors in reader and edit modes, including narrow and collapsed sidebars. Links and branch toggles remain separate click targets, and keyboard focus stays visible on the active control.

In the editor, a document title can extend to the branch arrow, or to the edge of a row with no children. Hovering over the row or tabbing into it reveals **Delete doc** followed by **Add doc**. Long titles end in an ellipsis to make room. Touch screens show the actions directly.

The root add-page button stays visible, centered and keyboard-accessible in the collapsed sidebar and beneath a compact ancestor chain. Its first click opens the existing page-type menu without requiring another click to expand the sidebar. Choose **Markdown** to open its submenu. **New** expands the sidebar and opens the title and filename form. **Import** opens a device file picker and adds the chosen Markdown under that parent. While you drag Markdown over the tree, the surrounding pages make room for a temporary row at the prospective sibling or child position. The row follows the pointer and disappears when you cancel or leave the tree. The Subformat menu always opens and lists every registered type. Types with an existing board remain visible but disabled with an "Already added" label; an empty registry shows an explanation inside the menu. Only a save in progress disables the Subformat menu trigger. Choosing an unadded type uses the selected parent, saves the page in the manifest, refreshes the choices and opens the new board. Keep the existing one-board-per-type constraint. Check this flow against real workspace data as well as menu error and retry states.

Subformat, Library and Format choices open beside the add-page menu, 4 px to its right and aligned with the selected row. Point their disclosure chevrons to the right. When the right side cannot fit the choices, use the left side if it fits; otherwise keep the choices within the viewport. Shift tall menus upward and retain vertical scrolling without changing focus, dismissal or creation behavior.

When the sidebar is collapsed, keep the version selector visible as a compact control with its version number and disclosure indicator. Hide the separate label and latest-status text while retaining the full accessible name and tooltip. Open a readable-width picker within the viewport rather than squeezing the choices into the icon rail. Keep the expanded layout and version switching behavior. The add button and version control must also remain usable on narrow screens and with reduced motion.

During navigation, reveal one solid accent color inside the selected sidebar label's letters, once from left to right, starting on the click before waiting for a response. The filled portion keeps that same color, with a sharp boundary and no blended band, repeated sweep, pulse, underline, bar or background card. Keep the label's width unchanged. The fill helps the reader estimate the wait: use the last successful click-to-content duration for that destination, otherwise the most recent navigation duration, with a conservative 1.5-second initial estimate when no measurement exists. Keep these measurements in the current page session, exclude canceled, failed and no-fetch navigations, and allow at least 240 ms for the estimate. Start promptly and decelerate smoothly toward 90% over three times the estimated duration, leaving a gentle tail when the request takes longer than expected. This is an estimate of waiting time, not an invented byte count.

Page responses calculate and advertise the UTF-8 byte length of their final serialized body in Content-Length before sending it. Once bytes arrive with a reliable total, use their actual received proportion, carrying the current forward speed into a smooth arrival within 240 ms. Duplicate, decreasing, or lagging byte updates must not stop the existing motion or move behind the already visible fill. Unknown, compressed and buffered responses keep the initial time estimate until usable byte progress or completion arrives. Never hardcode data sizes or substitute source-file size for the response length. Reserve the final 5% until the destination is successfully applied, then fill the remaining letters within 240 ms while preserving velocity. Keep the entire selected label in the accent color after completion; selecting another destination clears that completion state. Clear busy semantics as soon as the content is applied, without delaying navigation for the animation. Failures and canceled requests clear their effects and animation immediately without showing completion. Measure the visible text once before starting the fill, and reuse that width throughout the load. Only the selected label animates, using one interruptible animation without a polling loop. Reduced motion suppresses the estimated sweep and updates actual progress and completion immediately; forced colors use readable system text. Preserve keyboard focus and text readability.

Select the site name at the top to open the root document. The name is highlighted while the root is open; its children appear in the tree below. In edit mode, focus the name and press F2 to rename it, or double-click it.

Titles that link to another document, site page or website are underlined and use the link color. Ordinary content titles keep their normal styling, and no auxiliary destination icon is shown. Regular clicks open content inside dooc; Web URLs fill the central pane with a borderless iframe on desktop and mobile, retaining the sidebar in both reader and editor. Middle clicks and Ctrl/Cmd-clicks open another tab; Web URLs open the original website directly in that tab. Only a confirmed framing refusal shows the external-opening action. See [Clicks and link titles](dooc-docs/contents/md/manifest.md#clicks-and-link-titles).

![Sidebar](dooc-docs/contents/html/ux-sidebar.html)

## Interaction and update model

### Space + arrow page jump

In the reader, click the page body, then hold Space and press an arrow key to follow the document tree. In the editor, click the body of a single preview or focus one of the two split panes to use the same shortcuts. Page jump is enabled by default. The editor saves the **space+arrow page jump** checkbox in **View settings** in this browser.

| Shortcut | Destination |
| --- | --- |
| Space + Up | Previous page at the same level |
| Space + Down | Next page at the same level |
| Space + Right | First child page; expand the current branch and enter its child in the same action |
| Space + Left | Parent page; top-level pages return to the root document |

The root document has no siblings or parent. At a boundary, the shortcut leaves the selection in place. Navigation follows the authored tree at every sidebar width. A collapsed sidebar does not require an extra keypress before navigation. Moving to a child opens its branch before selecting it, and preserves the existing sidebar motion and reduced-motion behavior.

The shortcut never intercepts typing, IME composition, source editing, form controls, buttons, interactive diagrams, media controls, dialogs, menus, or embedded frames. Focus stays in the reading pane through navigation so repeated commands continue to work. Standalone arrow keys retain their normal behavior. Space is held as a possible chord without scrolling; releasing Space without an arrow scrolls the reading pane down by one page. Releasing Space after a page jump does not scroll. Blur, hidden tabs, focus leaving the reading area, and disabling the setting clear the held-key state.

Selection and branch expansion update synchronously. Page content loads through the same navigation path as ordinary links, sharing cancellation, unsaved-draft handling, browser history, and stale-response protection. Each repeated arrow starts from the latest requested page, even while its content is loading; it never waits for an earlier request or a collapse animation. A canceled or failed navigation restores the actual selection. The same shortcut works in the reader, the editor preview, and standalone HTML.

Chrome and Firefox document Space as page scrolling, but do not list a Space-plus-arrow chord as a built-in browser shortcut. Input focus and native control behavior still take precedence. See [Chrome shortcuts](https://support.google.com/chrome/answer/157179?hl=en) and [Firefox shortcuts](https://support.mozilla.org/en-US/kb/keyboard-shortcuts-perform-firefox-tasks-quickly).

Implementation touches the shared page shell and shortcut handler, existing navigation/focus integration, the editor setting, and browser regressions. Checks cover sibling/parent/child boundaries, closed branches, collapsed sidebars, held-key repeats, delayed and reversed responses, split panes, checkbox persistence, typing, Space-only scrolling, blur/reset, and standalone readers.

Navigation must respond to the user's latest selection independently of document rendering. `/api/nav` reads the manifest, icons and language availability without compiling document bodies or loading resource collections. The workspace server allows concurrent reads between writes; Git reads remain ordered with each other, while mutations wait for earlier reads and writes. Browser storage retains its transaction lock because operations share one filesystem snapshot.

| Area | Required behavior |
| --- | --- |
| Page and pane navigation | Highlight the requested destination immediately. Share cancellation across clicks and browser history. Refresh a restored pane in the background, and never replace a newer selection with its response. Wait for short state changes without dropping the latest click. |
| Transport | Carry `AbortSignal` through workspace HTTP, scoped clients and protocol messages. Reject canceled calls immediately, skip canceled operations before execution, and keep an already started write atomic. |
| External changes | Apply only the latest document and navigation response. Retain the union of changed files until that update completes, so a later image change cannot hide an earlier document change. |
| Sidebar motion | Keep page icons at the same height as the sidebar changes width. Center the guide on its parent icon. When icons align, show the line from the bottom of one icon to the top of the next. Keep the joins continuous while closing or reopening and honor reduced motion. |
| Drag and drop | Accept moves before, after or inside a page, and back to the root through the site header, final add row or empty tree area. Insert preview rows at their destination depth, temporarily reveal a closed parent on hover, reject cycles and read-only sources, and capture the original workspace until the move finishes. Clear drag state on cancellation and defer tree reconciliation during a drag. |
| Focus and current page | Keep `aria-current` aligned with the visible selection. Restore the corresponding file row control after redraws. Move keyboard focus from an activated article link to the destination heading without taking focus from sidebar controls. |
| Tool refresh | Keep each Files pane bound to its workspace during language changes. Refresh Git and open search results on content events while preserving drafts, queries, selection and focus. |
| Themes and menus | Restore each preview pane's document theme after visiting tools. Escape closes the language list in the sidebar. |
| Expanded figures | Support zoom buttons, keyboard zoom and pan, middle-button pan, and touch pan and pinch. Release pointer state on button release, cancellation, lost capture, blur, hidden tabs and dialog close. |

Regression checks exercise delayed pane loads, repeated Back/Forward, reversed responses, overlapping content notifications, multiple Files panes, focused drafts during background updates, large trees, and mouse, keyboard and touch input. External websites continue to fill the central pane in a borderless iframe; sites that refuse framing retain the external-opening fallback.

## Use the workspace tools

Selecting a tool opens it in the active pane immediately. In **Files**, you can start typing in the search box while the file list loads. Large lists appear in batches. **Library**, **Format** and **Subformats** show which collection is loading. You can switch tools or go back while you wait. If a collection fails to load, the visible pane tries again automatically. Switching tools cancels the pending request.

| Task | Guide |
| --- | --- |
| Add, rename or move a page | [Organize content](dooc-docs/contents/md/editor.md#organize-content) |
| Set the site title or define the page tree in source | [Manifest](dooc-docs/contents/md/manifest.md) |
| Embed a file from the workspace | [File embeds](dooc-docs/contents/md/embeds.md) |
| Open a record board and edit its schema | [Structured records](dooc-docs/contents/md/subformats.md) |
| Save or restore a checkpoint | [History](dooc-docs/contents/md/workspaces.md#history) |
| Connect a content service | [Plugins](dooc-docs/contents/md/plugins.md) |

Return to [Screen layout](dooc-docs/contents/md/ux-layout.md) for the whole screen, or continue to [Editor header](dooc-docs/contents/md/ux-header.md) for the editing controls.

## Document tree disclosure

The arrow beside a document title changes in place as you open the branch.
A right arrow means the branch is closed. Select it once to show the immediate
children and a single down arrow. If the branch has deeper levels, select the
arrow again to open them all. Two down arrows show that every level is open.
Select the arrow once more to close the branch. A branch with only one level
of children switches directly between open and closed.

The same control beside the root document title operates on the entire document
tree. Workspace tools remain visible when that tree is collapsed. Enter or Space
activates the focused control, and the expansion state is retained for the tab.
