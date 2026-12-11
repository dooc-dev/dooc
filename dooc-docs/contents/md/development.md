Work from a source checkout to change dooc itself. To install dooc and start the editor, follow [Getting Started](dooc-docs/contents/md/index.md#getting-started). Plugin authors can start with [Write a plugin](dooc-docs/contents/md/plugin-dev.md).

Feature records describe implemented work and open gaps. [Release](dooc-docs/contents/md/release.md) describes publication and distribution checks.

## Set up and run

```sh
mise install
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium
pnpm run hooks:install
mise run docs
```

| Task | Where edits go |
| --- | --- |
| `mise run docs` | Edits the handbook in the checkout using the root `dooc.yaml`. |
| `mise run tmp` | Copies the root manifest, handbook contents, and themes, including uncommitted changes and new unignored files. Saves last for this run and the copy is deleted on exit. |

Both tasks start an editor on port 2000 and a read-only reader on port 2001. The two processes share the selected document, so a save in the editor appears in the reader.

`mise run tmp` enables in-tab WebMCP and native HTTP MCP for both applications. Open the editor or reader URL in a WebMCP-capable browser to use tools on the temporary copy immediately. The editor can read and write, and the reader can read those edits. For terminal MCP, use the MCP URL printed beside each application. Each listener gets a separate available port.

Each `tmp` session has its own local Git repository. Restart the task to pick up later changes from the checkout.

```text
dooc · editor
  Client: http://localhost:2000/

dooc · reader
  Client: http://localhost:2001/
```

Use `mise run tmp --port 4900` to start a temporary session alongside the documentation editor. Its reader defaults to port 4901. Both tasks accept `--port` (or `--editor-port`) and `--reader-port`, for example `mise run docs --editor-port 2100 --reader-port 2101`. Choose two available, distinct ports between 1 and 65535. An editor on port 65535 requires an explicit reader port.

Use `mise run editor` or `mise run reader` to start a single application with its own sample playground. Choose its port with `--port`. The editor playground includes in-tab WebMCP. For in-tab tools in the reader or native HTTP MCP in either application, use `mise run tmp`.

Each application serves its UI at `/` and connects to the working files through a WebSocket upgrade at that same root. The development reader shows the latest saved edits through its read-only workspace connection. Published reader commands use their document version selection.

The pnpm workspace and its `packages/*` and `plugins` packages remain the development and build structure.

Opening either client URL connects to the selected workspace directly. Application source changes restart the server and reload the browser. Unsaved editor changes defer the browser reload until they are saved. A hot reload keeps the current temporary copy.

## Sample playgrounds

`mise run editor` generates its playground in `build/dev/editor/`. `mise run reader` uses `build/dev/reader/`. Each playground has its own Git repository with `main` and `example` branches. Restarting either task resets its playground.

While the task runs, changes to `dooc.yaml`, `dooc-docs/contents/`, `themes/`, `sample/dooc-sample-project`, and `scripts/fixtures/dev-workspace` update their generated copies and trigger document hot reload. A file changed locally in the playground is kept; the terminal lists any conflicting source update. Git history, runtime settings and unrelated local files remain in place. Other sample workspaces, including the URL gallery, are opened by passing their folder to the CLI and watch their own files directly.

The development task loads the local demo plugins into the generated workspace. It copies tracked and unignored new documentation and sample inputs into that playground; local reports, studies and build output stay outside it.

The playground sidebar and home page list the handbook [README.md](dooc-docs/contents/md/README.md) first, followed by **Getting Started**, **Concept**, **Usage**, **Specification**, **UseCases**, and [AGENTS.md](dooc-docs/contents/md/AGENTS.md). The four sections that follow the documentation contain the examples. **Features** combines editing, form, history, and iframe demonstrations with the complete feature inventory. **Project delivery** contains the linked sample records. **Formats** exposes every semantic content group and working gallery examples. **Library** provides URL references, URL previews, a sample project skill, and local plugin demos. English, Japanese, and Chinese home pages share these entry points. LLM replies and external MCP clients require a connection chosen by the user.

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

`mise run dooc` forwards arguments unchanged and resolves project paths from the invocation directory. Regular editor and reader commands watch document changes and update the page automatically. `mise run docs` and `mise run tmp` also watch application source code. `mise run packed` takes the same CLI arguments, builds first, and runs only the npm package's published files through its `bin` entry.

## Build and verify

```sh
pnpm check
mise run packed --help
mise run binary
./build/bin/dooc --help
```

`pnpm run hooks:install` enables the tracked pre-commit hook for this checkout. Commits that change application code, build inputs, tests, samples, themes or handbook assets run the full Chromium suite. The hook builds a temporary checkout from the staged files and installs the locked dependencies there. You can continue to keep unrelated edits in your working tree. Commits limited to handbook prose or the Homebrew formula skip the browser run.

`pnpm check` runs Biome, TypeScript, the production build, unit tests, all Chromium scenarios, installer checks, npm package contents checks and a packed plugin SDK consumer check. To run the browser scenarios directly, use `pnpm build && pnpm test:browser`.

Pushes, pull requests and release preparation run `pnpm run check:ci`. Its two Chromium scenarios open the packaged editor and reader from a standalone HTML file and from a nested static site. The release workflow also builds and tests native executables for Linux (glibc) and macOS on x64 and arm64. Use `mise run binary` to exercise the executable on your own machine.

Production npm packages and standalone executables include runtime assets such as fonts, syntax grammars, and the Japanese proofreading dictionary. To read the handbook from a published installation, `dooc reader run --repo https://github.com/dooc-dev/dooc.git` clones the repository using system Git. `dooc self docs` downloads the root manifest, handbook contents, and themes from GitHub `main` into `<os.tmpdir()>/dooc-docs-<random>/`, without Git. Both readers remove their temporary workspace on exit and leave the invocation directory untouched. Edit pages in `dooc-docs/contents/` and register them in the root `dooc.yaml`.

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

The handbook home displays the repository README with links relative to the handbook workspace. Its first child is [Getting Started](dooc-docs/contents/md/index.md#getting-started), which covers installation through editor startup. Use **Concept** for the ideas behind dooc and **Usage** for authoring, editing, and publishing. Put exact syntax and behavior in **Specification**. Use **UseCases** to show how an existing workspace answers a concrete question. Keep fictional operational data in the standalone samples.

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
