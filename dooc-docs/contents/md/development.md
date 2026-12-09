Work from a source checkout to change dooc itself. To install dooc and start the editor, follow [Getting Started](contents/md/index.md#getting-started). Plugin authors can start with [Write a plugin](contents/md/plugin-dev.md).

Feature records describe implemented work and open gaps. [Release](contents/md/release.md) describes publication and distribution checks.

## Set up and run

```sh
mise install
pnpm install --frozen-lockfile
mise run docs
```

| Task | Where edits go |
| --- | --- |
| `mise run docs` | Saves directly to the checkout's `dooc-docs/`. Edits persist across runs. |
| `mise run tmp` | Starts from a fresh copy of the current `dooc-docs/`, including uncommitted changes and new unignored files. Saves last for this run and the copy is deleted on exit. |

Both tasks start an editor on port 2000 and a read-only reader on port 2001. The two processes share the selected document, so a save in the editor appears in the reader. Each process has its own MCP endpoint.

Each `tmp` session has its own local Git repository. Restart the task to pick up later changes from `dooc-docs/`.

```text
dooc · editor
  Client: http://localhost:2000/client/
  MCP:    http://localhost:2000/mcp
  Server: ws://localhost:2000/server

dooc · reader
  Client: http://localhost:2001/client/
  MCP:    http://localhost:2001/mcp
```

Use `mise run tmp --port 4900` to start a temporary session alongside the documentation editor. Its reader defaults to port 4901. Both tasks accept `--port` (or `--editor-port`) and `--reader-port`, for example `mise run docs --editor-port 2100 --reader-port 2101`. Choose two available, distinct ports between 1 and 65535. An editor on port 65535 requires an explicit reader port.

Use `mise run editor` or `mise run reader` to start a single application with its own sample playground. Choose its port with `--port`.

On each port, `/` redirects to `/client/`. Editor exposes its editable workspace at `/server`. Reader carries its read-only connection through `/client` and has no `/server` endpoint. Reader MCP lists only read tools and rejects mutation tools even when called by name. Its pages and MCP read the current working files, including saved edits that have not been committed. Published reader commands still use their document version selection.

The pnpm workspace and its `packages/*` and `plugins` packages remain the development and build structure.

Opening either client URL connects to the selected workspace directly. Application source changes restart the server and reload the browser. Unsaved editor changes defer the browser reload until they are saved. A hot reload keeps the current temporary copy.

## Sample playgrounds

`mise run editor` generates its playground in `build/dev/editor/`. `mise run reader` uses `build/dev/reader/`. Each playground has its own Git repository with `main` and `example` branches. Restarting either task resets its playground.

While the task runs, changes in `dooc-docs`, `sample/dooc-sample-project`, and `scripts/fixtures/dev-workspace` update their generated copies and trigger document hot reload. A file changed locally in the playground is kept; the terminal lists any conflicting source update. Git history, runtime settings and unrelated local files remain in place. Other sample workspaces, including the URL gallery, are opened explicitly with `--project` and watch their own files directly.

The development task loads the local demo plugins into the generated workspace. It copies tracked and unignored new documentation and sample inputs into that playground; local reports, studies and build output stay outside it.

The playground sidebar and home page both start with **Getting Started**, **Concept**, **Usage**, **Specification**, and **UseCases**. Getting Started opens the product introduction and startup guide. The four sections that follow the documentation contain the examples. **Features** combines editing, form, history, and iframe demonstrations with the complete feature inventory. **Project delivery** contains the linked sample records. **Formats** exposes every semantic content group and working gallery examples. **Library** provides URL references, URL previews, a sample project skill, and local plugin demos. English, Japanese, and Chinese home pages share these entry points. LLM replies and external MCP clients require a connection chosen by the user.

**Features → Iframe test page** opens a local page that permits embedding. The development task serves it on an available loopback port and stops it with the task. Use it to check that reader and editor retain the sidebar while displaying a website. **dooc.dev** remains available to check framing refusal.

Check the iframe page in both light and dark themes. It intentionally uses a transparent background and browser-default text colors, so it catches a white iframe background hiding white text in dark mode. Confirm that the heading and body are visible, not just that the frame request succeeds.

## Run the source CLI

Select a document explicitly with `--project`.

```sh
mise run dooc --help
mise run dooc editor run node --client --server --project dooc-docs
mise run dooc reader run node --client --server --project dooc-docs
mise run dooc build dooc-docs/dooc.yaml
```

From inside `dooc-docs/`, `mise run dooc editor` or `mise run dooc reader` opens that directory's `dooc.yaml` with all components. These are aliases for `run node --all`; options such as `--port 4000` and `--project team.dooc.yaml` override the defaults.

`mise run dooc` forwards arguments unchanged and resolves project paths from the invocation directory. Regular editor and reader commands watch document changes and update the page automatically. `mise run docs` and `mise run tmp` also watch application source code. `mise run packed` takes the same CLI arguments, builds first, and runs only the npm package's published files through its `bin` entry.

## Build and verify

```sh
pnpm exec playwright install --with-deps chromium
pnpm check
mise run packed --help
mise run binary
./build/bin/dooc --help
```

`pnpm check` runs Biome, TypeScript, the production build, unit tests, Chromium browser tests, installer tests, npm package contents checks, and a packed plugin SDK consumer check. Install Chromium once after installing dependencies. To rerun only browser checks, use `pnpm build && pnpm test:browser`; each check uses an isolated browser context and disposable document workspaces. Check and release CI install Chromium before running the same suite. `pnpm test:package` verifies that the npm package includes runtime files without bundling documentation or sample workspaces. `mise run binary` builds and tests a standalone executable for the current machine. Binary CI builds and tests Linux (glibc) and macOS on x64 and arm64; Windows and musl Linux are not targets.

Production npm packages and standalone executables include runtime assets such as fonts, syntax grammars, and the Japanese proofreading dictionary. They do not bundle `dooc-docs`; `dooc reader run node --client --server --project dooc-docs --repo https://github.com/dooc-dev/dooc.git` clones the repository at runtime using system Git. `dooc self docs` downloads the `dooc-docs/` subtree from GitHub `main` into `<os.tmpdir()>/dooc-docs-<random>/`, without Git. Both readers remove their temporary workspace on exit and leave the invocation directory untouched. Edit the tracked documentation in `dooc-docs`, and register new public pages in its `dooc.yaml`.

## Release

```sh
mise run release dooc patch
mise run release dooc-plugin patch
```

Both commands dispatch GitHub Actions on `main` and wait for publishing to finish. The checklist, what each workflow publishes, and failure recovery are in [Release](contents/md/release.md).

## Repository documents and samples

`dooc-docs/` contains the product reference, UX notes and development guides. Standalone fictional workspaces live in `sample/dooc-sample-saas/` and `sample/dooc-sample-project/`. `sample/dooc-sample-urls/` demonstrates every document URL kind and click behavior; see [Sample workspaces](contents/md/samples.md) for their contents and launch commands.

Integration source lives in `sample/examples/`. The development task loads `sample/examples/reader-plugins/index.mjs` automatically. Pass `--reader-plugins ./sample/examples/reader-plugins/index.mjs` to a regular CLI command to check the same demo integrations. Build its installable extension with `pnpm build:sample-extension`; the output is `build/sample-extension.zip`.

Keep each sample self-contained: no links or schema references to sibling workspaces. Update its authored HTML snapshots when the source data changes. The workspace tests check compilation, local links, record templates, and paths stored in records.

## Keep documentation organized

The home page introduces dooc and includes **Getting Started** underneath, from installation through editor startup. Use **Concept** for the ideas behind dooc and **Usage** for authoring, editing, and publishing. Put exact syntax and behavior in **Specification**. Use **UseCases** to show how an existing workspace answers a concrete question. Keep fictional operational data in the standalone samples.

Register new pages in `dooc-docs/dooc.yaml`, update links when a section moves, and run the document export checks after changing embedded assets.

## Generated files and reports

Write task-specific designs in ignored `dooc-docs/design/` before implementation. Store skill reports, dependency inventories, screenshots, comparison sheets and other verification output under ignored `build/` or the operating system's temporary directory. Keep durable behavior and actionable follow-up in the product guides and feature records. Public pages must not link to ignored artifacts.

| Path | Repository policy |
| --- | --- |
| `dooc-docs/`, `sample/`, `scripts/fixtures/` | Track authored guides, manifests, records, diagrams and test inputs |
| `build/`, `dist/` at any depth | Ignore compiled HTML, archives, binaries and generated playgrounds |
| `dooc-editor-node/`, `dooc-editor-web/`, `dooc-reader-node/`, `dooc-reader-web/` | Ignore default application build directories at any depth |
| `.dooc/user/`, `.dooc/snapshots/`, `.dooc/versions/`, `.dooc/versions.json`, `.dooc/versions.lock` | Ignore local credentials, history and build state; back up hash-version history separately |
| `dooc-docs/design/`, reports, screenshots and legacy icon/theme studies | Keep local; exclude from Git and public navigation |
| `.dooc/fonts/`, `.dooc/code-languages/`, `.dooc/editor-tools/` | Track project inputs required by rendering and editing |

Do not ignore an entire document workspace or all HTML, images, SVGs, JSON, PDFs or logs. The README image, documentation diagrams, fictional `.log` records in the SaaS sample, authored HTML snapshots and the generated CSS module required by the runtime remain source inputs. `dooc-imports/` contains referenced child-document sources used by compilation and source ZIPs; it is not a publication output directory and follows the compiler's source-ignore rules.

The adopted site mark has a 160 × 160 viewBox, a 9-unit rounded stroke and the original colors: `#1a1e23` on light backgrounds and `#FFFFFF` on dark backgrounds. Its production SVGs remain tracked; experimental icon and palette comparisons are local review artifacts.

Git ignore rules also cover test output, coverage, local caches, logs, editor backups and temporary files. Adding an ignore rule does not untrack an existing file: use `git rm --cached` for reviewed local artifacts while retaining their working copies. Source-export tests verify documentation and samples from tracked files so local artifacts cannot hide missing dependencies.
