Run `dooc diff` to compare committed HEAD with the saved document. Text and JSON go to stdout by default. HTML produces a self-contained review of the selected document and its dependencies. PDF prints the review using an installed Chrome or Chromium. Set `DOOC_CHROMIUM` to the browser executable if it is outside your PATH. The CLI works with the npm package and standalone binary.

To check whether the implementation matches the guide at a single snapshot, ask your coding agent for a [semantic diff](dooc-docs/contents/md/code-and-docs.md#read-a-semantic-diff) with the `code-docs-diff` skill. It can find discrepancies even when neither file has changed.

## Command

In the editor, open the **Git** card, select **Diff only** or **Diff in all**, then choose **Generate diff viewer**. The preview compares the current commit with the saved document. The frame shows your branch name. Use its download icon to save the review on screen for offline use, or close it with **Escape**. The header counts files under **Updated**, **Created**, **Deleted** and **Renamed**. Expand the file count for paths, added and deleted line counts, and links to each comparison. This works after the first commit in Git repositories opened through the workspace server or in the browser.

| View | How to read it |
| --- | --- |
| **Diff in all** | Navigate the document sidebar, including muted unchanged titles. Green marks additions, orange marks edits, and red marks deletions. A moved reference has a gray row at its old location and a green row at its new location. Both rows open the page and link to the other location. |
| **Diff only** | Each heading shows the document path. On narrow screens the middle of the path shortens first. Read the previous text on the left and the new text on the right. The background highlights only the changed characters, even when an entire line was added or removed. A rename shows both paths with an arrow. An addition or deletion leaves the opposite column blank. |

The file counts sit beside the two revisions. In **Diff only**, a changed project manifest appears first. **Directly referenced files** includes the document pages in sidebar order and assets declared in either manifest, such as icons. **Files without a direct reference** includes inputs used by those pages, such as an embedded CSV. Empty groups are hidden.

Each Markdown and SVG comparison has its own switch. **Reader** opens the rendered content. Choose **Editor** to inspect the source without editing it. Both columns switch together. Other comparisons keep their current view. Text comparisons keep their height when you switch. Plain text and configuration files open as source. Images use a visual comparison.

The numbers beside the text refer to the original line positions in each file. **Reader** shows the first source line of each passage. **Editor** shows each source line. A vertical line beside each changed passage marks deletions in red and additions in green. Use the expand icon above a comparison to reveal the complete file on both sides. Select it again to return to the excerpts. Both sides scroll together in long comparisons.

When a file has references, each side shows a **References** count. Select either count to expand the comparison and see the corresponding paths and source lines below each version. Two chapters embedding the same CSV in the same way share a table preview on each side. In **Diff in all**, the left and right panel icons at an embed switch between the previous and current versions. Active HTML and unsupported media keep a file reference without running embedded code.

```text
dooc diff [<to> | <from> <to>] [options]

--format text|json|html|pdf  Output format; default: text
--project <path>            Workspace folder or manifest; default: ./dooc.yaml
--view only|all             Document view for HTML and PDF; default: only
--out <file>               Output file; relative to the invocation directory
--exit-code                Return 1 when differences exist; errors return 2
--help, -h                 Show usage and selector examples
```

```sh
# Compare committed HEAD with saved working files.
dooc diff

# Compare the preceding document version with the latest document version.
dooc diff latest

# Compare two explicit document versions, in the written direction.
dooc diff 1.2.0 1.3.0
dooc diff latest~2 latest

# Compare two Git snapshots directly.
dooc diff git:main git:feature

# Automatically package only changes for a file attachment.
dooc diff --format html --out review.html
dooc diff latest --format html --out release-review.html
dooc diff --format html --view all --out whole-document.html

# Reuse the comparison for automation or a printable review.
dooc diff latest --format json --out review.json
dooc diff latest --format pdf --out review.pdf
dooc diff git:HEAD current --exit-code
```

Use `--project` to choose the workspace. The positional arguments select revisions. The format remains explicit; a file extension does not change the serializer. The initial command has no manual chapter selection, full-workspace export, Slack integration, or manifest configuration switches.

### Endpoint selection

| Selector | Meaning |
| --- | --- |
| `current` | A frozen capture of the current workspace's saved files |
| `latest` | The highest available committed or retained document version, using existing numeric version ordering |
| `latest~N` | Entry N positions below `latest` in that descending version list; `latest~0` equals `latest` |
| `1.2.3` | That exact document version in the selected manifest's catalog |
| `git:<ref>` | A Git commit selected by a branch, tag, SHA, or supported ancestry suffix, for example `git:HEAD~2` |

`latest~1` counts document versions, not commits and not subtraction from the patch number. Unrelated commits do not create a new document version. `git:HEAD~1` follows the first parent by Git's [revision rules](https://git-scm.com/docs/gitrevisions). Bare integers such as `0` and `1`, `latest-1`, and the misspelling `latast` are not aliases. Errors suggest the supported spelling without silently changing the requested endpoint.

The existing meaning of `latest` must remain unchanged. It is a numeric maximum and can differ from HEAD if a branch lowers or reuses version numbers. The selected manifest and current branch's existing first-parent catalog determine document selectors. Repeated version labels use the catalog's existing representative revision; a caller requiring a specific occurrence uses `git:<SHA>`. Every report includes the concrete source identity alongside the human version label.

| Operands | Expanded comparison |
| --- | --- |
| None | `git:HEAD` to `current` in a Git workspace; this default is confirmed |
| `current` | The same comparison as no operands |
| One document selector | Its preceding lower entry in the available version catalog to the selected entry |
| One `git:<ref>` | The selected commit's first parent to that commit |
| Two selectors | The first endpoint to the second endpoint, without reordering |

For example, `dooc diff latest~1` compares `latest~2` to `latest~1`. A single argument means "the change introduced by this version"; this differs from Git's single-commit working-tree shorthand and must be explicit in help. When a predecessor is unavailable, fail with a clear explanation; do not invent an empty version or silently compare with the working tree. Equal endpoints produce a valid empty report. Explicit reversed endpoints intentionally reverse additions and deletions.

Outside Git, reuse existing retained snapshots for document selectors. If a baseline exists, no operands compare the latest retained snapshot with `current`. Otherwise report that a historical baseline is required. `git:` always requires Git. No new snapshot store is introduced.

Two explicit endpoints are compared directly. There is no implicit merge-base calculation and no `A..B` or `A...B` syntax in the first release. Git also distinguishes a [two-endpoint diff from revision ranges](https://git-scm.com/docs/git-diff). A later PR-review mode must be explicit about choosing a merge base.

### Output behavior

Text and JSON go to stdout unless `--out` is supplied. Text uses color only on an appropriate terminal and respects `NO_COLOR`; redirected output is plain text. JSON is one versioned machine-readable object. Progress, diagnostics outside the report, and written-file paths go to stderr.

HTML and PDF default to `<project>/build/diff.html` and `<project>/build/diff.pdf`, using the existing named-manifest subdirectory convention. `--out` overrides the exact file path. Report the completed artifact's byte size. Write atomically and reject destinations that would overwrite source files, manifests, or Git metadata. A failed export preserves the previous output.

Successful comparisons return 0, including an empty diff. With `--exit-code`, a completed comparison with changes returns 1. Invocation, unavailable-history, snapshot, and export failures return 2. A timeout that prevents detailed text comparison must never be interpreted as no changes.

## Review in a pull request

On GitHub, the `dooc-dev/actions/diff` action runs this comparison for each pull request. It uploads the HTML review as a workflow artifact and links to it from one comment.

| Part | What it shows |
| --- | --- |
| Comment | Changed document files, the kind of change and the line counts |
| HTML artifact | The **Diff only** view. Set the `view` input to `all` for **Diff in all** |
| Job summary | The same list as the comment, also when the token cannot write comments |

The action compares the head commit with the commit where the pull request left its base branch. See [Review pull requests](dooc-docs/contents/md/ci.md#review-pull-requests) for the workflow file and its limits.

## Resolve snapshots, then compare

Git supplies committed source data. It does not supply the presentation model. Resolve both selectors once to immutable commit IDs or retained snapshot IDs, capture the working tree if requested, and compare the resulting document inputs. Do not check out another revision, stash, stage, commit, or modify version counters.

`current` contains the final saved working files, including referenced untracked files allowed by existing source rules. Staging does not change the comparison baseline. The index is not a separate endpoint. CLI commands cannot see unsaved browser drafts. The editor may explicitly overlay its drafts when comparing with `Current (unsaved)`; capture that overlay and give it a content digest so an exported review represents exactly what was shown. A later edit marks the displayed comparison as stale instead of silently moving its anchors.

Read the manifest and dependency graph independently at each endpoint. Compare the union of both graphs so deleted files and removed references remain visible. Include relevant manifests, source pages, records, schemas, local embeds, translations, and theme variants under the existing ownership and dependency rules. Exclude unrelated repository files, generated output, caches, and runtime credential stores. A formatting-only source change still appears even if it does not advance the semantic document version.

Use the selected manifest's scope, including local included documents. A remote section has its own source repository and version catalog. Git-hosted dependencies need retained content or an immutable recorded revision; today's moving remote branch is not evidence of its historical content. Missing required historical inputs are errors. External URL content is not compared merely because its live response changes; compare the authored URL and any already captured immutable data.

Resolve refs with argument-based Git calls and validate that they identify one commit. Do not pass user text through a shell, accept option-like refs, run repository-configured diff drivers, or execute historical configuration and plugins. Reuse existing path, symlink, size, and read-only snapshot validation. Freeze a consistent capture or fail if files change during capture. Missing objects and shallow history must produce actionable errors rather than guessed versions.

## Planned reader and editor integration

The CLI already reports the manifest, resolved endpoints and content hashes, an ordered comparison ID, and individual file changes. The following design extends that report with contextual reader and editor views, affected-document attribution, and review anchors.

```text
Selected versions -> frozen source snapshots -> ChangeSet
                                               |
                         +---------------------+------------------+
                         |                                        |
                Reader/editor                            Review artifact
                Full document + markers                  File patches or title-based views
                                                         text / JSON / HTML / PDF
```

Do not make the reader reconstruct a complete document from a patch, and do not serialize the full reader state into a compact attachment.

### Comparison contract

| Field | Contract |
| --- | --- |
| `schemaVersion` | Version of the comparison data contract; initially 1 |
| `comparisonId` | Deterministic digest of ordered snapshot identities, manifest scope, and contract version; not an authorization token |
| `scope` | Selected manifest and source identity; portable metadata excludes local absolute paths and credential-bearing URLs |
| `from`, `to` | Requested selector, resolved revision, optional document version, immutable content digest, and dirty/draft state |
| `changes` | Changed file entries, old/new paths, presence in each document graph, change kind, content hashes, and text hunks with character edits or binary metadata |
| `affectedDocuments` | Documents whose rendered content is affected by a changed dependency, with the reason and responsible changed file |
| `diagnostics` | Structured failures or limitations, including unavailable fine-grained rendering; never silently missing changes |

Full snapshots remain separate inputs, accessible through the current source and workspace layers. They are not mandatory fields in serialized JSON. Keep source ranges and identities independent of generated DOM IDs and visual hunk numbering.

Text comparisons retain whitespace and final-newline changes. Hunk display uses one-based line numbers. Source anchors use zero-based, half-open UTF-16 offsets into the exact decoded source, plus its content hash; do not normalize Unicode before identifying an anchor. Unsupported text encodings and binary formats get metadata comparisons instead of lossy text decoding. Source bytes and membership are authoritative; parsed structure improves presentation but does not hide source changes.

Match identical paths first. A unique equal-content deletion/addition pair may be labeled a rename; ambiguous pairs remain additions/deletions. A move with content edits may initially be represented as deletion plus addition. Do not require heuristic rename detection for correctness or comment identity.

### Automatic review selection

Text and JSON select changed files across the source graphs for both endpoints. They include additions, deletions, renames and changed references. Text hunks carry three lines of context on either side. JSON declares `coverage: "changes"`. Each text change has an ordered `edits` array. The `insert`, `delete` and `replace` entries include exact `from` and `to` text, zero-based UTF-16 offsets with an exclusive end, and one-based starting line and column. The comparison keeps Unicode grapheme clusters intact. A large replacement can have `coarse: true` when the character comparison reaches its limit.

HTML and PDF follow sidebar titles. Adding a sibling leaves the existing titles in place. When an identical reference, title and content have a new position, the full sidebar retains a link at the previous position. Ambiguous cross-branch references stay separate. A changed dependency with no direct page gets its own entry with the locations that use it in either snapshot.

**Diff only** includes both versions of each compared file, including unchanged text hidden in collapsed cards. It omits unrelated unchanged chapters. **Diff in all** includes unchanged pages so they can be opened offline. Deleted titles open their earlier content. Consider what recipients can read before sharing a downloaded HTML file.

## Reader and editor

The reader is a reading surface: show the target version's full document with additions and modifications marked. Deleted text or blocks remain available at their previous position or in a clearly labeled adjacent deletion entry. Removed pages remain reachable through the changes list. Offer a switch to a review view listing changed files, unified changes, and optional side-by-side comparison.

Add a Compare action alongside the existing version control. The comparison header names From and To, their actual versions/revisions, and any unsaved state. Selectors use the owning manifest's catalog. A reader defaults to the displayed version and its preceding available published version; the editor defaults to committed HEAD and current content. Opening a comparison never switches branches or saves drafts. Closing it restores the previous reading/editing position.

In the editor, reuse the existing base-text and CodeMirror diff decorations for source editing, but distinguish their normal HEAD baseline from an explicitly selected comparison baseline. A comparison between two historical versions stays read-only. Keep the current draft available when the user returns.

The changes list shows additions, modifications, deletions, and affected dependencies with text labels, not color alone. Provide next/previous change navigation, keyboard focus, accessible version labels, and a narrow-screen stacked layout. Large file lists render incrementally. Empty, loading, stale, missing-history, unavailable-preview, and denied-version states are explicit. If a page disappeared, retain its old content in review instead of routing to an unrelated page.

Reader publication rules apply to both endpoints before any snapshot or diff data is returned. `--versions latest` cannot expose a hidden preceding version through comparison. If only one version is published, explain that comparison requires another published version. Apply the same checks in the workspace server and browser Worker. Readers cannot resolve arbitrary `git:` refs or `current` to unpublished local content. A static reader can compare only snapshots already delivered to it.

## Portable HTML and PDF

The standalone HTML uses the reader’s sidebar links, typography, theme palette, and Markdown renderer. In **Diff only**, edited blocks and native source lines are marked on their respective sides. Supported images open inline. Other binary files show their size and content hash. The comparison header identifies both revisions and expands to list file changes. Sidebar navigation and source switching work directly from disk with scripts disabled.

`dooc diff --format pdf` prints the file inventory and every comparison fully expanded in Reader view. The default `--view only` includes unchanged passages in the compared files and the complete reference lists on both sides. Use `--view all` to include unchanged chapters too. Printing the HTML in a browser uses the same layout and preserves your on-screen selections.

The CLI uses Chrome or Chromium installed on the machine. Set `DOOC_CHROMIUM` to an executable path when needed. A missing browser or failed print returns status 2 and preserves an existing output file.

## Future connected comments

Reading an attachment stays offline. Connecting to a review service is an explicit later action and does not change the compared snapshots. The service stores comments separately from the HTML. A copied HTML file retains its snapshot and comparison identities, so it can reconnect to the same review without embedding an account or credential. Anyone receiving the attachment can read its embedded content, including deleted old text; later authentication protects service operations, not already delivered content.

A comment anchor records the service's validated repository/document binding, manifest, immutable revision or draft digest, old/new side, source path, content hash, source range, and quoted text with surrounding context. A line number, version number, or generated hunk ID alone is insufficient. Comments on removed text attach to the old side. Do not silently move an ambiguous anchor onto a later version; retain it as outdated or unresolved.

Reuse the existing external-authentication and host-transport boundary described in [Publishing](dooc-docs/contents/md/publishing.md). The configured review service owns authorization, login integration, and comment storage. An identity provider URL alone does not provide a comments API. Neither an embedded endpoint nor a matching digest grants permission to read a version or post a comment. Changing services requires a new validated binding and session; credentials do not transfer between destinations.

Local `file://` documents commonly have opaque origins under the browser's [same-origin policy](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy#file_origins). Offline reading is the initial guarantee. For connected review, use a trusted HTTPS host that opens the portable data with its authenticated transport. Do not promise that changing an authentication URL makes an arbitrary downloaded HTML file a valid OAuth client, and do not broadly allow credentialed `Origin: null` requests. A future local bridge would need a separate origin and authentication design.

Keep access tokens, cookies, and secrets out of HTML, JSON, and PDF. Connect only after the reviewer selects a trusted destination; never upload source data simply because the file was opened. Posting a comment is a distinct permission from editing the document. The initial release creates no authentication UI, comment backend, synchronization queue, or Slack sender.

## Integration design

| Area | Existing code to reuse or extend |
| --- | --- |
| Version selection and source capture | `packages/engine/src/core/document-version.ts`, `packages/server/src/document-versions.ts`, `packages/workspace/src/browser-versions.ts`, retained snapshot helpers |
| Dependency scope | `packages/engine/src/compiler/export.ts`, `version-input.ts`, manifest ownership and source-origin helpers; collect both endpoints without executing configuration |
| Shared comparison | A small engine module using the already installed `diff` package; pure inputs and one change model for the workspace server and browser Worker |
| CLI and output | `packages/server/src/cli.ts`, `build-output.ts`; dedicated comparison dispatch and compact serializers |
| Workspace access | `packages/server/src/workspace-server.ts`, `packages/frontend/src/workspace-worker.ts`, `packages/workspace/src/read-only.ts`, capability advertisement and request tests |
| Reader/editor | `packages/frontend/src/document-versions-ui.ts`, `edit-git-diff.ts`, `document-application.ts`, shared controls and localization files |
| Portable rendering | Existing compiler/frontend rendering and bundle infrastructure; a compact review entry without the whole editor application |
| Packaging | `package.json`, lockfile and build assets; the npm package lists `diff` as a runtime dependency, and the standalone executable bundles it |
| Documentation and verification | CLI/version documentation when released; version, section, browser-version, diff, read-only, CLI, build, package, and browser fixtures |

Do not replace existing Git status operations or version-switch behavior with this feature. In particular, the editor can open the catalog's current entry as a mutable workspace today; comparison must use its pinned historical source reader instead. Raw Git endpoints require validated immutable snapshot access rather than bypassing published-version checks through the existing open-version operation. No new public SDK or MCP tool is required for this design.

Implement in coherent steps: shared comparison and text/JSON; compact standalone HTML and shared reader/editor views; then the production PDF path. All requested output formats remain in scope. Connected comments and a terminal TUI follow only as separate requested features. Each released step must label its actual supported formats accurately.

### Acceptance cases

- No operands compare HEAD with final saved working content, including staged edits and referenced untracked additions; unsaved editor drafts require the explicitly labeled overlay.
- Document offsets skip unrelated commits, preserve existing numeric ordering, and differ correctly from first-parent Git offsets. Initial versions, unavailable predecessors, detached HEAD, reused labels, and reversed endpoints have defined results.
- Added/deleted files, reference removal, identical-content renames, changed dependencies, binary files, whitespace, missing final newlines, and malformed renderable content remain visible.
- A one-paragraph change produces a file-level patch in JSON and a title-level comparison in Diff only. An unrelated unchanged chapter is absent from both artifacts and remains navigable in Diff in all.
- Original files, drafts, index, HEAD, branches, and retained version state are unchanged after both successful and failed comparisons.
- A reader cannot compare or export a hidden old version, unpublished dirty content, or an arbitrary SHA. The workspace server and browser Worker enforce the same endpoint restrictions.
- Text and JSON stdout remain clean; exit codes distinguish differences from errors. Failed writes retain the prior artifact, and source destinations are rejected.
- A copied HTML file opened offline shows additions, deletions, comparison identity, and binary omission notices without repository access or network requests. Embedded hostile markup stays inert.
- Reader full-document markers, deleted-page navigation, editor draft return, narrow layouts, keyboard review, and stale results are checked in browser tests.
- PDF includes every changed section without clipped lines or hidden collapsed blocks. Packaged npm and standalone distributions verify the chosen PDF runtime before the format is released.

This document is the implementation design only. Existing commands and application behavior remain unchanged until the corresponding code and checks are added.
