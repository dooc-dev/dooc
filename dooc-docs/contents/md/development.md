This guide explains how to work on dooc from a source checkout. To run the editor without building it yourself, see [Install & update](dooc-docs/contents/md/install.md#install). To extend the editor, see [Write a plugin](dooc-docs/contents/md/plugin-dev.md).

Feature records describe implemented work and open gaps. [Performance](dooc-docs/contents/md/performance.md) shows where time goes and how to repeat the measurements. [Release](dooc-docs/contents/md/release.md) describes publication and distribution checks.

## Changes in 0.0.42 through 0.0.53

| Version | What to try |
| --- | --- |
| 0.0.53 | Open a CSV table or a [custom file viewer](dooc-docs/contents/md/file-viewer-plugins.md) in a new tab, then save the file to see the preview update. Select an incoming [pull request](dooc-docs/contents/md/workspaces.md#pull-requests-in-the-header) to review changes in the editor. |
| 0.0.52 | Open an [image](dooc-docs/contents/md/media.md) in another tab and update the file while the reader or editor is open. Visit [Performance](dooc-docs/contents/md/performance.md) to review compiler and workspace timings and look up a migration task by number. |
| 0.0.51 | In a [hosted workspace](dooc-docs/contents/md/editor.md#review-changes-in-a-hosted-workspace), open an incoming pull request from its target branch. You can retry an interrupted push without losing local commits. |
| 0.0.50 | Edit a page and choose the amber [Commit](dooc-docs/contents/md/workspaces.md#workspaces-and-branches) button. Start typing while the editor checks Git. Confirm the scope and watch the ring spin around the commit icon. With **Auto push** off, **Push** turns blue until you publish the commit. |
| 0.0.49 | Open or update a [pull request](dooc-docs/contents/md/workspaces.md#pull-requests-in-the-header) from the header. The arrow stays in place while the ring spins around it. With reduced motion enabled, the ring stays still and the arrow changes color. |
| 0.0.48 | Reload a long document and select another chapter while the first page loads. The heading and formatted text appear together. In the editor, switch **Auto commit** on and off to see how it affects [line markers](dooc-docs/contents/md/workspaces.md#workspaces-and-branches). |
| 0.0.47 | Turn off **Auto save** and [save](dooc-docs/contents/md/editor.md#edit-and-save-a-page) a page. While the first save is in progress, edit it again and save once more. Reopen the page to check both edits. Try adding a document link to an external [callout](dooc-docs/contents/md/blocks.md#callouth) and find it in the link graph. |
| 0.0.46 | Turn off **Auto save**, edit an embedded text file and choose [Save](dooc-docs/contents/md/editor.md#edit-and-save-a-page). Rename a heading and check the [links](dooc-docs/contents/md/markdown.md#links) in the draft. Commit your changes and reopen the version list. |
| 0.0.45 | Edit a long page with code blocks and embedded files. Choose [Commit](dooc-docs/contents/md/workspaces.md#workspaces-and-branches) beside the branch name, check which changes will be included and keep editing during the push. In a [merge review](dooc-docs/contents/md/workspaces.md#resolve-branch-conflicts), expand an incoming commit to inspect its patches. |
| 0.0.44 | Open and merge a [pull request](dooc-docs/contents/md/workspaces.md#pull-requests-in-the-header) from the header. Scroll across joined pages to check that the text stays in place as the next page loads. |
| 0.0.43 | Embed a local [3D model](dooc-docs/contents/md/file-viewer-plugins.md#3d-models) in Markdown. Drag to rotate it in the standard editor or reader. |
| 0.0.42 | Set automatic commits and pushes separately for each branch. Enable [LLM features](dooc-docs/contents/md/llm.md) in **View settings** to use chat. |

The [release records](dooc-docs/contents/md/release.md#release-records) list individual changes and download checksums starting with 0.0.44.

## Changes in 0.0.41

| Area | What to try |
| --- | --- |
| [Startup](dooc-docs/contents/md/ux-sidebar.md) | Open a large document and select a chapter while the first page loads. The sidebar appears before the icons and full page. The version field stays blank until the version is known. |
| [Editing](dooc-docs/contents/md/markdown.md) | Edit a page that embeds a text file. The preview includes your unsaved changes. Previewing and saving the current page skip collections on unrelated pages and can proceed while the working copy loads its version history. |
| [Themes](dooc-docs/contents/md/variants.md) | Reload a document with a single theme. The preview follows the document theme and the source editor keeps its own setting. Embedded HTML figures apply the preview theme before they appear. |
| [Images](dooc-docs/contents/md/media.md#images) | Resize the reading pane. Images and SVG figures in the text fill the column and keep their proportions. |
| [Editor language](dooc-docs/contents/md/ux-header.md) | Switch back to English in **View settings** while a board, branch comparison or preview is open. The controls and their accessible names update in place. The document keeps its own language. |
| [Handbook skills](dooc-docs/contents/md/web-mcp.md#project-skills) | Start from the [handbook home](README.md). Use `sync` to reconcile code and docs, `d2c` to implement documented behavior, or `c2d` to document verified behavior. |

## Changes in 0.0.40

Set [`system.gitignore`](dooc-docs/contents/md/manifest.md#ignore-file) to choose the ignore rules for a workspace. Automatic discovery skips nested `node_modules` and `__pycache__` directories in code projects.

## Changes in 0.0.39

| Area | What to try |
| --- | --- |
| [Reading](dooc-docs/contents/md/ux-sidebar.md) | Choose joined, compact or single pages beside **Aa**. Scroll across a chapter boundary and back. The address, sidebar and editor follow the chapter while the editor retains drafts and undo history. |
| [Git](dooc-docs/contents/md/workspaces.md#resolve-branch-conflicts) | Compare two local branches in the editor. Resolve text conflicts one block at a time, then stage the merge for review. This works with local Git and saved browser repositories. |
| [Branch settings](dooc-docs/contents/md/workspaces.md#workspaces-and-branches) | Fetch a branch from origin or delete an unused local branch. Set automatic commits and pushes in each branch row. The gear opens project settings for automatic pulls. |
| [Editor controls](dooc-docs/contents/md/ux-header.md) | Open **View settings** for **Split view**. Turn off **Auto save** to show **Save**. Press **Shift+Alt+F** in the source editor to format and check a draft. |
| [Sidebar](dooc-docs/contents/md/ux-sidebar.md) | Choose the page language with the globe and configure **MCP connection** beside **Page layout** in the editor. The MCP icon stays in place during reload. The version field stays visible when only one version is available. |
| [Diagnostics](dooc-docs/contents/md/ux-sidebar.md) | Follow a conflict, broken reference or validation error from a folded branch to the affected page and source lines. The two sides of a row distinguish page issues from subpage totals. |
| [Workspace tools](dooc-docs/contents/md/ux-sidebar.md#use-the-workspace-tools) | Open Files and start filtering while rows load. Switch away from a pending collection, then return to it without losing the document draft. |
| [Previews](dooc-docs/contents/md/media.md) | Images reserve space using their dimensions. Loading content above the visible paragraph keeps that paragraph in place. Visible pages, collections and figures retry failed reads automatically. |
| [Appearance](dooc-docs/contents/md/variants.md) | In split view, set one preview to light and the other to dark. The sidebar follows the selected pane. Each diagram and the **Create branch** dialog use the theme of their pane. The source editor keeps its own theme. |

The standalone `dooc-docs/contents/svg/dooc-loading.svg` includes a static reduced-motion state. The applications keep their own loading cards.

## Feature board on 2026-12-21

The **Specification → Feature gaps** board lists 34 records. It marks 18 as shipped, 5 as planned and 11 as missing. The table lists all open records by area. Bold entries have high priority.

| Area | Shipped | Planned | Missing |
| --- | ---: | --- | --- |
| Runtime | 12 | Versioned `dooc.yaml` interface, initial resource preview overflow | — |
| Release | 4 | Separate releases for the manifest interface and editor | Signed executables |
| MCP | 2 | — | **Subformat tools**, Library queries |
| Security | 0 | Additional authorization for child manifests, plugin isolation | **Security policy**, security model guide, code scanning, reader approval before running plugins |
| Supply chain | 0 | — | **Dependency audits in CI**, automated dependency updates, license checks, GitHub Actions pinned to commits |

The preview overflow report still needs a reproducible example. Images with known dimensions already reserve space to keep the surrounding text in place.

## Set up and run

Install rustup for source builds. The Rust workspace pins version 1.95.0 and the WebAssembly target. The source CLI, tests and playgrounds prepare the bindings on first use and rebuild them when their Rust inputs change. Installed packages already include the engine. See [Build and select an engine](dooc-docs/contents/md/performance.md#build-and-select-an-engine) to compare Wasm and native builds.

```sh
mise install
(cd rust && rustup show active-toolchain && rustup target add wasm32-unknown-unknown)
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium
pnpm run hooks:install
mise run docs
```

| Task | Where edits go |
| --- | --- |
| `mise run docs` | Edits the handbook in the checkout using the root `dooc.yaml`. |
| `mise run tmp` | Copies the root manifest, README, handbook contents, and themes, including uncommitted changes and new unignored files. Saves last for this run and the copy is deleted on exit. |

Both tasks start an editor on port 2000 and a read-only reader on port 2001. The two processes share the selected document, so a save in the editor appears in the reader.

Each `mise run tmp` session opens the original handbook on `main`. Its history holds earlier editions of the front page, so the version selector lists several versions. The temporary branches change the introductions of three randomly selected pages. On `test` the pages start with step-by-step exercises. On `review` they start with review checklists. On `notes` they invite readers to suggest improvements. Choose **Merge** on `main` and select any of these branches to see three conflicts. You can also compare `test` with `review`. Each branch adds a checklist and a page list, updates a plan and removes a reminder under `merge-examples/` in the disposable copy. Open the filter beside the arrows to explore **New**, **Conflict**, **Updated** and **Deleted**. With all four enabled, you can navigate eleven locations.

The session also creates a private local `origin` inside the temporary directory. Open `test` and choose **Pull** in the Git panel to get one additional commit. Choose **Fetch from origin** to get the remote-only `example` branch with its own walkthrough drafts. The fetch runs in the background, so you can keep editing and switching branches until its result appears. The gear beside **Delete** opens the automatic pull and commit settings. Exiting the session removes both repositories.

To try a direct merge, open `notes`, which already matches `origin/notes`, and select the merge button beside its name. Choose `main`, resolve the three introductions and confirm. The merge commit stays in the temporary copy until you push it to the local `origin`. The session has no pull-request provider.

`mise run tmp` enables in-tab WebMCP and native HTTP MCP for both applications. Open the editor or reader URL in a WebMCP-capable browser to use tools on the temporary copy immediately. The editor can read and write, and the reader can read those edits. For terminal MCP, use the MCP URL printed beside each application. Each listener gets a separate available port.

Each `tmp` session has its own local Git repository. Restart the task to pick up later changes from the checkout.

```text
Editor  http://localhost:2000/  MCP  http://localhost:4100/mcp
Reader  http://localhost:2001/  MCP  http://localhost:4101/mcp
```

Use `mise run tmp --port 4900` to start a temporary session alongside the documentation editor. Its reader defaults to port 4901. Both tasks accept `--port` (or `--editor-port`) and `--reader-port`, for example `mise run docs --editor-port 2100 --reader-port 2101`. Choose two available, distinct ports between 1 and 65535. An editor on port 65535 requires an explicit reader port.

Use `mise run editor` or `mise run reader` to start a single application with its own sample playground. Choose its port with `--port`. The editor playground includes in-tab WebMCP. For in-tab tools in the reader or native HTTP MCP in either application, use `mise run tmp`.

Each application serves its UI at `/` and connects to the working files through a WebSocket upgrade at that same root. The development reader shows the latest saved edits through its read-only workspace connection. Published reader commands use their document version selection.

The pnpm workspace and its `packages/*` and `plugins` packages remain the development and build structure.

Opening either client URL connects to the selected workspace directly. With `mise run docs`, the editor picks up handbook changes as you save them. Restart the task to apply TypeScript changes to the editor. The reader and the other development tasks still restart on application source changes and reload the browser. Unsaved editor changes defer the browser reload until they are saved. A hot reload keeps the current temporary copy.

## Sample playgrounds

`mise run editor` generates its playground in `build/dev/editor/`. `mise run reader` uses `build/dev/reader/`. Each playground has its own Git repository with `main` and `example` branches. Restarting either task resets its playground.

While the task runs, changes to `dooc.yaml`, `README.md`, `dooc-docs/contents/`, `themes/`, `sample/dooc-sample-project`, and `scripts/fixtures/dev-workspace` update their generated copies and trigger document hot reload. The playground keeps local edits and lists conflicting source updates in the terminal. Git history, runtime settings and unrelated local files remain in place. Other sample workspaces, including the URL gallery, are opened by passing their folder to the CLI and watch their own files directly.

The development task loads the local demo plugins into the generated workspace. It copies tracked and unignored new documentation and sample inputs into that playground; local reports, studies and build output stay outside it.

The playground sidebar and home page list the handbook [README.md](README.md) first, followed by **Concept**, **Usage**, **Specification**, **UseCases**, and [AGENTS.md](dooc-docs/contents/md/AGENTS.md). The four sections that follow the documentation contain the examples. **Features** combines editing, form, history, and iframe demonstrations with the complete feature inventory. **Project delivery** contains the linked sample records. **Formats** exposes every semantic content group and working gallery examples. **Library** provides URL references, URL previews, the handbook skills, a sample project skill, and local plugin demos. English, Japanese, and Chinese home pages share these entry points. LLM replies and external MCP clients require a connection chosen by the user.

**Features → Iframe test page** opens a local page that permits embedding. The development task serves it on an available loopback port and stops it with the task. Use it to check that reader and editor retain the sidebar while displaying a website. **dooc.dev** remains available to check framing refusal.

Check the iframe page in both light and dark themes. It intentionally uses a transparent background and browser-default text colors, so it catches a white iframe background hiding white text in dark mode. Confirm that the heading and body are visible, not just that the frame request succeeds.

## Run the source CLI

Pass a workspace folder or manifest after the command.

```sh
mise run dooc --help
mise run dooc editor run .
mise run dooc reader run .
mise run dooc reader embed dooc.yaml
```

Run these commands from the repository root to open the handbook with local workspace services. Use `mise run dooc editor run team.dooc.yaml --port 4000` to change the manifest and port.

`mise run dooc` forwards arguments unchanged and resolves project paths from the invocation directory. Regular editor and reader commands watch document changes and update the page automatically. `mise run packed` takes the same CLI arguments, builds first, and runs only the npm package's published files through its `bin` entry.

## Build and verify

```sh
pnpm check
mise run packed --help
mise run binary
./build/bin/dooc --help
```

`pnpm run hooks:install` enables the tracked `pre-commit` and `commit-msg` hooks. Run it again if you installed only the earlier browser hook. The hook installs the locked dependencies in a temporary checkout of the staged files, keeping unrelated working tree edits out of the tests.

Commits run no tests by default. Push the commit and let Check run them in parallel on GitHub, including the Chromium suites the change can affect.

| Staged change | Browser suites |
| --- | --- |
| Handbook prose, release records, unit tests, CI, hooks | None |
| A script in `scripts/test/` | The suites that use it |
| A module listed for one feature | That feature and the standalone smoke scenarios |
| Anything else | All |

The feature list is in `scripts/ci/browser-suites.ts`. A unit test compares it with the real imports and fails when a listed module becomes shared.

To check before pushing, choose a mode for one commit.

```sh
DOOC_PRECOMMIT=browser git commit -m "Update the editor"
DOOC_PRECOMMIT=skip-actions git commit -m "Update the editor"
DOOC_PRECOMMIT=ci git commit -m "Update the editor"
```

`browser` builds the staged files and runs only the suites selected above.

`skip-actions` runs the same jobs as Check and Performance on this machine, plus the affected browser suites, and GitHub then skips those two workflows for the commit. It covers every change since the last commit that passed locally or on GitHub, so an earlier failure stays in scope. To use it for every commit in this checkout, run `git config dooc.precommit skip-actions`. `DOOC_PRECOMMIT` overrides that setting.

`ci` always runs everything: `pnpm check`, the Wasm engine, the packed npm installation, the standalone executable for the current machine and the performance suite. It does not skip GitHub.

In every mode a failure stops the commit. Performance results are saved under `build/pre-commit/<tree>/performance/`. The hook uses up to four Vitest workers to leave CPU time for Git operations. Set `VITEST_MAX_WORKERS` to change that.

After the checks succeed, `skip-actions` adds a `Dooc-Local-Checks` trailer with the staged tree ID. Check and Performance skip their jobs on a push to `main` if the head commit carries its own tree ID there. GitHub still lists the workflows. Pull requests, manual runs and releases keep their checks. Treat the trailer as a statement by the committer. GitHub cannot verify the local test result independently.

Check and Performance also skip jobs that a change cannot affect:

| Change limited to | Check | Performance |
| --- | --- | --- |
| `README.md`, handbook pages, GIFs and release records | Documentation job, no browser suites | Runs, because it measures the handbook |
| Tests, release scripts, Git hooks and other workflows | All jobs, browser suites as listed above | Skipped |
| Anything else | All jobs, browser suites as listed above | Runs |

The path lists are in `scripts/ci/changes.ts`, and CI verifies them. A job runs without the files that may skip it, so it fails if it starts to need one. The documentation job also checks that each of its tests fails without those pages. On `main` the comparison starts at the last commit that passed the same workflow, so a cancelled or failed run is never skipped over. To run everything, dispatch the workflow manually.

Check splits the selected browser suites over several runners. `seconds` in `scripts/ci/browser-suites.ts` holds the measured duration of each suite and only affects how evenly they are split.

Builds reuse the compiled Wasm while the Rust sources, lockfile, toolchain and `scripts/build/rust.mjs` stay the same. The files live in `~/.cache/dooc/rust` and are shared by every checkout. Set `DOOC_RUST_CACHE` to another folder, or to `off` to compile every time. Check and Performance keep the same folder between runs. Published packages and executables are always compiled from source.

`pnpm check` runs Biome, TypeScript, the production build, unit tests, all Chromium scenarios, installer checks, npm package contents checks and a packed plugin SDK consumer check. To run the browser scenarios directly, use `pnpm build && pnpm test:browser`. Up to four test files run in parallel. Each process owns its browser and temporary workspace and runs its scenarios in order.

After building, you can run single suites by name or select a scenario. On a machine with limited memory, the last command runs every file in turn.

```sh
pnpm test:browser reviews llm
node --import tsx --test --test-name-pattern="Header commit" scripts/test/*.browser.mjs
node --import tsx --test --test-concurrency=1 scripts/test/application-html.mjs scripts/test/*.browser.mjs
```

Use `pnpm run check:ci` to reproduce the full hosted checks locally. For code changes on pushes to main, pull requests and release preparation, GitHub Actions divides Vitest between two runners. A third runner checks formatting, types, the build and packages, then opens the editor and reader from a standalone HTML file and a nested static site in Chromium. The release workflow also builds and tests native executables for Linux (glibc) and macOS on x64 and arm64. Use `mise run binary` to exercise the executable on your own machine.

Production npm packages and standalone executables include runtime assets such as fonts, syntax grammars, and the Japanese proofreading dictionary. To read the handbook from a published installation, `dooc reader run --repo https://github.com/dooc-dev/dooc.git` clones the repository using system Git. `dooc self docs` downloads the root manifest, README, handbook contents, and themes from GitHub `main` into `<os.tmpdir()>/dooc-docs-<random>/`, without Git. Both readers remove their temporary workspace on exit and leave the invocation directory untouched. Edit pages in `dooc-docs/contents/` and register them in the root `dooc.yaml`.

## Release

```sh
mise run release dooc patch
mise run release dooc-plugin patch
```

Both commands dispatch GitHub Actions on `main` and wait for publishing to finish. The checklist, what each workflow publishes, and failure recovery are in [Release](dooc-docs/contents/md/release.md).

## Repository documents and samples

`dooc-docs/` contains the product reference, UX notes and development guides. Standalone fictional workspaces live in `sample/dooc-sample-saas/` and `sample/dooc-sample-project/`. `sample/dooc-sample-urls/` demonstrates every document URL kind and click behavior; see [Sample workspaces](dooc-docs/contents/md/samples.md) for their contents and launch commands.

Integration source lives in `sample/examples/`. The development task loads `sample/examples/reader-plugins/index.mjs` automatically. Pass `--reader-plugins ./sample/examples/reader-plugins/index.mjs` to a regular CLI command to check the same demo integrations. Build its installable extension with `pnpm build:sample-extension`; the output is `build/sample-extension.zip`.

Keep each sample self-contained: no links or schema references to sibling workspaces. Update its authored HTML snapshots when the source data changes. The workspace tests check compilation, local links, record templates, and paths stored in records.

## Keep documentation organized

The [handbook home](README.md) shows how to connect a coding agent, choose a dooc skill, and open the editor. The root manifest publishes the skills in `dooc-docs/contents/skills/` over MCP. Use **Concept** for the ideas behind dooc and **Usage** for authoring, editing, and publishing. Put exact syntax and behavior in **Specification**. Use **UseCases** to show how an existing workspace answers a concrete question. Keep fictional operational data in the standalone samples.

Register new pages in the root `dooc.yaml`, update links when a section moves, and run the document export checks after changing embedded assets.

## Generated files and reports

Write task-specific designs in ignored `dooc-docs/design/` before implementation. Store skill reports, dependency inventories, screenshots, comparison sheets and other verification output under ignored `build/` or the operating system's temporary directory. Keep durable behavior and actionable follow-up in the product guides and feature records. Public pages must not link to ignored artifacts.

| Path | Repository policy |
| --- | --- |
| `dooc.yaml`, `dooc-docs/contents/`, `themes/`, `sample/`, `scripts/fixtures/` | Track authored guides, manifests, records, diagrams and test inputs |
| `build/`, `dist/` at any depth | Ignore compiled HTML, archives, binaries and generated playgrounds |
| `dooc-editor/`, `dooc-reader/` | Ignore default application build directories at any depth |
| `.dooc/user/`, `.dooc/snapshots/`, `.dooc/versions/`, `.dooc/versions.json`, `.dooc/versions.lock` | Ignore local credentials, history and build state; back up hash-version history separately |
| `dooc-docs/design/`, reports, screenshots and legacy icon/theme studies | Keep local; exclude from Git and public navigation |
| `.dooc/fonts/`, `.dooc/code-languages/`, `.dooc/editor-tools/` | Track project inputs required by rendering and editing |

Do not ignore an entire document workspace or all HTML, images, SVGs, JSON, PDFs or logs. The README image, documentation diagrams, fictional `.log` records in the SaaS sample, authored HTML snapshots and the generated CSS module required by the runtime remain source inputs. `dooc-imports/` contains referenced child-document sources used by compilation and source ZIPs; it is not a publication output directory and follows the compiler's source-ignore rules.

The adopted site mark has a 160 × 160 viewBox, a 9-unit rounded stroke and the original colors: `#1a1e23` on light backgrounds and `#FFFFFF` on dark backgrounds. Its production SVGs remain tracked; experimental icon and palette comparisons are local review artifacts.

Git ignore rules also cover test output, coverage, local caches, logs, editor backups and temporary files. Adding an ignore rule does not untrack an existing file: use `git rm --cached` for reviewed local artifacts while retaining their working copies. Source-export tests verify documentation and samples from tracked files so local artifacts cannot hide missing dependencies.
