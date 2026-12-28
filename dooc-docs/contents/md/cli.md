Run `dooc` in a workspace folder to start the editor and the reader together. The editor opens at `http://localhost:3000/` and the reader at `http://localhost:3001/`. Pass a folder or manifest to open another workspace, as in `dooc ./handbook --port 4100`. If the folder has no manifest, `dooc` first creates `dooc.yaml`, as `dooc init` does. It never changes an existing one.

The output shows the manifest path and whether it was `created` or `existing`, then both addresses. Running the same command again while the apps are up prints the same summary and exits.

In a Git workspace, both apps show `-.-.-` and **Draft** before the first document commit. The local reader previews the saved files in read-only mode. Commit the manifest and its referenced files to create the first version, which defaults to `0.0.0`. From then on, the reader shows committed content.

To start one application, run `dooc editor run` or `dooc reader run` from any directory and choose a workspace in the app. Pass `.` to open the current folder, or supply a folder, manifest or local `file://` URL. Launch options work on their own, for example `dooc editor run --port 4100`.

| Source or service | Example |
| --- | --- |
| Local working folder | `dooc editor run ./handbook` |
| Document inside a Git clone | `dooc editor run --repo https://example.com/team/docs.git handbook` |
| Files on a running workspace server | `dooc reader run --workspace-url wss://workspace.example/` |
| Optional presence for an editor | `dooc editor run ./handbook --collab-url wss://presence.example/presence/handbook` |

A single app opens at `http://localhost:3000/`. Use `--port` to change its port. Passing a local path connects the app to that folder over a WebSocket at the same origin root. To also serve native HTTP MCP on a separate port, add `--mcp-port 4100`. Explicit native service options, such as `--mcp-transport stdio` and `--shared main`, default to the current folder's manifest. A remote workspace URL connects the client to that service.

Use `mise run docs` to edit the root handbook in place, or `mise run tmp` to try edits in a copy discarded on exit. Both start the editor and reader on ports `2000` and `2001` with application hot reload. The single-application tasks `mise run editor` and `mise run reader` open sample playgrounds. See [Development](dooc-docs/contents/md/development.md).

Use `dooc editor build` or `dooc reader build` for one portable HTML file. Add `--split` for a static site with separately served assets. To distribute a document, use `dooc reader embed` for HTML or `dooc reader embed --format zip` for its source files. [Application hosting](dooc-docs/contents/md/runtimes.md)

## Commands

Run `dooc help` for the command tree. Use `dooc help editor run` for launch options and `dooc help editor build` for the build options. Each command also accepts `--help` and `-h`.

| Command | Purpose |
| --- | --- |
| `dooc [path] [options]` | Start the editor and the reader together |
| `dooc editor build [--split] [--out <file-or-directory>]` | Build a portable editor or a static site for a CDN |
| `dooc editor run [path] [options]` | Start the editor with an optional workspace |
| `dooc reader build [--split] [--out <file-or-directory>]` | Build a portable reader or a static site for a CDN |
| `dooc reader embed [dooc.yaml] [out-dir]` | Build the reading page as one file: `build/index.html` |
| `dooc reader embed --format zip [dooc.yaml] [out-dir]` | Archive the workspace: `dist/bundle.zip` |
| `dooc reader run [path] [options]` | Start the reader with an optional workspace |
| `dooc editor run --collab-url <url>` | Prefill the presence server address. Available when building or running the editor. |
| `dooc editor-collab-server [--host <address>] [--port <port>] [--client-origin <origin>]` | Relay live presence between editors in a shared room. [Editor presence](dooc-docs/contents/md/workspaces.md#editor-presence) |
| `dooc init [path]` | Create a manifest without overwriting an existing one |
| `dooc check [dooc.yaml]` | Print a JSON consistency report |
| `dooc diff [<from>] [<to>]` | Compare saved files, document versions, or Git commits. Output text, JSON, HTML, or PDF. See [Document comparison](dooc-docs/contents/md/diff.md). |
| `dooc mcp [path]` | Serve editable workspace operations and dooc's own skills over stdio |
| `dooc editor run --mcp-transport stdio` | Serve editable workspace operations over stdio |
| `dooc reader run --mcp-transport stdio` | Serve read-only published content over stdio |
| `dooc relay --stdio` | Connect a Desktop MCP host to a browser workspace |
| `dooc relay --public-url <origin> --client-origin <origin>` | Host a browser MCP relay |
| `dooc plugin pack <built-dir> [zip]` | Package a plugin |
| `dooc plugin add <zip> [dooc.yaml] [port]` | Install a plugin and print login links |
| `dooc plugin login <id> [dooc.yaml] [port]` | Open an installed plugin's login flow |
| `dooc plugin remove <zip> [dooc.yaml]` | Remove an installed plugin ZIP and its workspace approval |
| `dooc font add <file> [dooc.yaml]` | Register a project font |
| `dooc font list [dooc.yaml]` | List project fonts |
| `dooc font remove <name> [dooc.yaml]` | Remove a project font |
| `dooc self update` | Update this dooc installation |
| `dooc self docs` | Download documentation and open a local reader |
| `dooc --version`, `dooc -v` | Print the installed dooc version |
| `dooc help [command] [subcommand]` | Show the command tree or a command’s options |

Application listeners bind to loopback. A portable application build writes `./dooc-editor.html` or `./dooc-reader.html` by default. A directory passed to `--out` receives `index.html`. The `--split` defaults are `./dooc-editor/` and `./dooc-reader/`, each containing `index.html` and `dooc-assets/`. Choose a fresh HTML entry point for each application build. Document HTML defaults to `build/` and source ZIPs to `dist/` beside the manifest. Named manifests use a subdirectory with the manifest name. Explicit relative output paths use the current working directory.

## Options

| Command | Option | Effect |
| --- | --- | --- |
| `dooc` | `--port <port>` | Set the editor port. The reader uses the next one. |
| `dooc` | `--repo`, `--workspace-url`, `--reader-plugins`, `--viewers`, `--tls-cert`, `--tls-key` | Apply to both applications, as described below. Other options need `editor run` or `reader run`. |
| `editor run` | `--shared <branch>` | Record shared-workspace snapshots on the named branch. Starts the client and file service by default. |
| `editor/reader run` | `--only <components>` | Select `client`, `server`, `mcp` or `web-mcp`. Use commas or repeat the option. |
| `editor/reader build` | `--only <components>` | Select the browser client with `client` or include browser tools with `web-mcp`. |
| `editor/reader build` | `--split` | Write `index.html`, scripts, styles and assets for static hosting. Use `--out <directory>` to choose the output directory. |
| `editor/reader run` | `--repo <url>` | Resolve the positional workspace path inside a Git clone |
| `editor/reader run` | `--tls-cert <pem> --tls-key <pem>` | Serve HTTPS and secure WebSockets |
| `editor/reader run`, `editor/reader build`, `reader embed` | `--viewers standard\|minimum` | Use the standard viewer set or bundle only Markdown |
| `editor/reader run` | `--reader-plugins <module>` | Load an explicit workspace plugin module |
| `editor/reader run` client | `--workspace-url <url>` | Connect the client to a file workspace. |
| `reader run`, `reader build` | `--versions <selection>` | Select published versions; default `latest`, or quote `*` for all |
| `reader embed` | `--format html\|zip` | Choose document HTML (default) or a source archive. |
| `reader embed` | `--reader-plugins <module>` | Load a build plugin module |
| `reader embed` | `--url-preview network\|embed` | Keep URL references (default) or capture remote embeds; static HTML uses `embed` |
| `reader embed` | `--mode static\|live` | Snapshot plugin cards or fetch them with the hosting page’s transport |
| `reader embed` | `--source-url <url>` | Set the base URL for record copy links |
| `reader embed` | `--download easy\|normal\|block` | Add resource downloads, keep browser defaults, or suppress in-page saving; default `normal` |
| `check` | `--only render,languages,themes` | Select checks; repeat the flag or use commas; the manifest is always checked |
| `check` | `--allow-shared-svg` | Allow identical SVG bytes across themes |
| `check` | `--warnings-as-errors` | Fail on warnings |
| `editor/reader run` | `--mcp-port <port>` | Serve native HTTP MCP on a separate, fixed port alongside the app. |
| `editor/reader run` | `--mcp-transport stdio\|http` | Select the native MCP transport. Used alone, this runs just MCP. |

| Environment variable | Effect |
| --- | --- |
| `DOOC_TLS_CERT`, `DOOC_TLS_KEY` | TLS defaults for HTTP listeners |
| `DOOC_READER_PLUGINS` | Reader-plugin default for local file services |
| `DOOC_USER_DIR` | Move personal plugin logins and approvals from `~/.dooc/` |

Explicit flags override their environment defaults. Builds require explicit plugin flags. See [Application hosting](dooc-docs/contents/md/runtimes.md#component-options) for all component options.

## Plugins and fonts

`plugin add` and `plugin login` start a local editor on port `5179` by default and print browser login links. Keep the command running while signing in. Pass the manifest before a custom port: `dooc plugin login tracker ./dooc.yaml 5181`. See [Plugins](dooc-docs/contents/md/plugins.md) for package installation and authentication.

`plugin remove` takes the installed ZIP file name shown in the **Plugins** tool: `dooc plugin remove tracker.zip ./dooc.yaml`. It removes that ZIP from `.dooc/plugins/` and clears its workspace approval without executing plugin code or starting a server. Saved logins remain available to other workspaces; sign out before removing the plugin to disconnect the account. Named manifests are accepted, and the default manifest is `./dooc.yaml`.

`font add` copies a TTF, OTF, WOFF, or WOFF2 file into the selected workspace's `.dooc/fonts/`. Existing names are never overwritten. `font list` prints registered file names as JSON; use that exact name with `font remove`. Registered fonts are included in HTML and ZIP bundles. Reload the reader after changing them.

## Typical session

```sh
mkdir my-docs && cd my-docs
dooc init
dooc editor run .
dooc check
dooc reader embed
```

`dooc editor run` keeps running while the editor is open. Save your changes and stop it with `Ctrl+C` before continuing, or run `dooc check` and `dooc reader embed` in another terminal.

## Git repositories

```sh
dooc reader run --repo https://github.com/dooc-dev/dooc.git
dooc editor run --repo https://github.com/dooc-dev/dooc.git
dooc editor run --repo git@example.com:team/docs.git handbook
```

The path selects a folder or manifest inside the clone. A folder opens its `dooc.yaml`. An explicit path can select `<name>.dooc.yaml`. Omitting the path with `--repo` selects `dooc.yaml` at the repository root. HTTPS, HTTP and SSH repositories use system Git and its configured credentials. Use the repository's clone URL.

Cloning opens the remote's default branch and retains the full Git repository, including history and the origin remote, so branch switching, commits, and pushes remain available. Use the editor's branch selector to open another branch.

`editor` saves the clone under `$XDG_DATA_HOME/dooc/workspaces` or `~/.local/share/dooc/workspaces`. Repeating the same normalized clone URL reopens that clone without fetching, pulling, or resetting it. Different document paths selected with that URL share the clone and its working tree. Use the editor's Git tools or Git directly to fetch remote updates. `reader` creates a fresh temporary clone on each launch and removes it on exit.

Remote sessions do not execute `docs.config.mjs`, activate workspace plugin ZIPs, or run configured external editor commands. An explicit local `--reader-plugins` module remains supported. Git hooks and checkout filters are disabled in saved clones; submodules are not initialized, and Git LFS content is not downloaded automatically. Documents that depend on these features need a locally prepared checkout opened without `--repo`.

Without `--repo`, the path is local: `dooc editor run .`. Local folders, manifest paths, and local `file://` URLs open directly, without cloning or deleting the original files. With `--repo`, the document path must be relative and stay within the cloned repository.

The terminal shows the local URL, operation logs, and Git clone progress. Other downloads show bytes and a percentage when the server supplies a size. Output is plain when redirected or when `NO_COLOR` is set. These messages go to stderr; JSON reports and MCP stdout stay machine-readable.

See [Install](dooc-docs/contents/md/install.md#open-the-documentation) for opening this documentation, [Update](dooc-docs/contents/md/install.md#update) for installation-specific update behavior, [Development](dooc-docs/contents/md/development.md) for source builds, and [Release](dooc-docs/contents/md/release.md) for publishing.

## Check report

`dooc check` prints one JSON report and sets the exit code. Use it as the first step of a [pipeline](dooc-docs/contents/md/ci.md).

| Check       | Verifies                                                      |
| ----------- | ------------------------------------------------------------- |
| `render`    | Every page compiles; local links and embeds resolve           |
| `languages` | Translations exist under `locales/` and are in their language |
| `themes`    | Theme variants exist under `themes/` and differ               |

| Exit code | Meaning                                         |
| --------- | ----------------------------------------------- |
| `0`       | Passed                                          |
| `1`       | Errors, or warnings with `--warnings-as-errors` |
| `2`       | The command could not run                       |

Each diagnostic also names what is wrong in `kind`.

| Kind | Meaning | Default |
| --- | --- | --- |
| `manifest` | `dooc.yaml` or the document layout is invalid | Error |
| `schema` | A record breaks its schema, or the schema or an embed's fields are invalid | Error |
| `syntax` | A file or block cannot be read or parsed | Error |
| `reference` | A page, heading, file or record that the content points to is missing | Error |
| `language` | Translation and language findings | Error or warning |
| `theme` | Theme variant findings | Error or warning |

Choose how each kind counts with `--error`, `--warn` and `--ignore`. Each option takes comma-separated kinds and can be repeated.

```sh
# Accept links to pages you have not written yet, but no broken records.
dooc check --warn reference

# Leave out language detection and fail on anything else.
dooc check --ignore language --warnings-as-errors
```

`--warn` reports a kind without failing, unless you also pass `--warnings-as-errors`. Informational notes never fail the check. `manifest` cannot be lowered, because an invalid manifest stops the check. Every registered record is checked, including records that no page shows. A field whose schema `pattern` ends with a registered extension, such as `\.task$`, must point to an existing record. HTML and ZIP builds always refuse `manifest`, `schema`, `syntax` and `reference` errors, whatever level you choose for the check.

Each diagnostic has a `code`, a `kind`, a `severity`, a `message`, and a `file`. `line` and `column` are optional and one-based when present. The report includes `schemaVersion`, `checks`, `diagnostics`, `summary`, and `exitCode`.

The CLI first resolves Git-hosted child manifests, which can require Git and network access. The checks then inspect the resolved local sources; embedded remote content is not fetched or verified and is reported as `REMOTE_UNCHECKED`. Language detection is a heuristic; detected mismatches produce warnings. Short text and unsupported formats can produce informational unchecked or inconclusive diagnostics. A passing report does not prove that remote resources are available or that every translation was recognized.

## Build output

`dooc reader embed` defaults to `--format html`. Add `--split` for a multi-file publication or use `--format zip` for workspace sources.

`dooc reader embed --format zip` collects authored dependencies such as child manifests, local pages, schemas, translations, theme variants, fonts and editor-tool definitions. Add `--url-preview embed` to capture supported remote embeds in the ZIP.

The default document outputs are `<project>/build/index.html` and `<project>/dist/bundle.zip`. A named manifest (`<name>.dooc.yaml`) uses `build/<name>/` and `dist/<name>/`; an explicit output directory is used as it is. The entry point is replaced atomically. Split builds also write content-addressed files under `dooc-assets/`. The HTML folder can be served as it is: archives are written to a different folder, so serving it does not publish them. `build/` and `dist/` are not treated as project content.

| Command | Opens | URL embeds |
| --- | --- | --- |
| `reader embed` | As one file | Fetched when opened |
| `reader embed --url-preview embed` | Offline, as one file | Stored in the file |
| `reader embed --mode live` | With host integration | Fetched when opened |
| `reader embed --split` | From an HTTP(S) host | Selected by `--url-preview` |
| `reader embed --format zip` | As a source workspace | Kept as URLs |
| `reader embed --format zip --url-preview embed` | After unpacking | Saved in the ZIP with updated references |

Both HTML and ZIP default to `--url-preview network`: remote embeds are not captured unless you ask for it. Live HTML requires `network`. `--mode static` selects and requires `embed`. Modes apply only to HTML. The host connects live plugin requests through `window.dooc.setPluginTransport(request)`; the bundle provides no login UI or credentials. Build plugin modules must declare their plugins without a reader `setup` callback. See [Plugins](dooc-docs/contents/md/plugins.md#plugins-in-a-build).

For reader HTML, set `--download easy|normal|block` or use the MCP `download` parameter. The default `normal` hides download buttons and keeps right-click saving. Use `easy` to show download buttons or `block` to suppress in-page downloads, context menus, save and print shortcuts, printed content and media dragging. Browser menus, native PDF viewers, developer tools and browser administrator policies apply independently. [Download behavior](dooc-docs/contents/md/publishing.md#choose-download-behavior)

Only embeds are captured; ordinary links stay links. Snapshots require public HTTPS without credentials or redirects. HTML snapshots capture the server's HTML and declarative assets without executing the source site's JavaScript or signing in. HTML network mode fetches content when opened; remote text requires CORS permission from its server. `reader embed --format zip` without `--url-preview embed` does not execute configuration or plugins, and does not capture remote embeds. Git-hosted child manifests are resolved before `reader embed` and `check`, including network-mode builds; this can require Git and network access. Their referenced source files are copied under `dooc-imports/` and included in source ZIPs. Authored manifest URLs are retained.

Remote snapshot downloads are limited to 2 MiB per file and 64 MiB / 256 remote assets per build. These download limits do not impose a hosting quota on local source files or generated artifacts. Local builds do not apply dooc.page's per-file hosting limit; deployment limits belong to the destination. A failed download stops the build before the previous output is replaced.

Reader application assets and document resources can be deployed separately: `dooc reader build` builds the reader without copying documents, and a host integration supplies its workspace at runtime. `dooc reader embed` defaults to one standalone HTML file. Use `--split` for a publication with separate pages, scripts, styles and deduplicated resource files. Pages load on navigation while the sidebar stays in place. JavaScript reuses the existing esbuild bundles and ESM diagram chunks; page HTML and styles are emitted as external files during rendering. Serve the complete output directory over HTTP(S), including when using `--mode static`. Opening a split publication with `file://` is not supported.

```sh
dooc reader embed dooc.yaml ./publish --split --compress \
  --max-file-size 25MiB --max-build-size 100MiB \
  --warnings-as-errors
```

`--max-file-size` checks each generated file and `--max-build-size` checks their combined bytes after resource optimization and deduplication, including the entry point, page HTML, JS, CSS, fonts and original downloads. Both limits are optional and imply `--split`; there is no default hosting quota. Values accept bytes or `KB`, `MB`, `GB` (decimal) and `KiB`, `MiB`, `GiB` (binary). Files are not arbitrarily sliced into byte chunks. If one document or resource still exceeds a limit, the build reports its output path and actual bytes and stops before replacing the previous entry point. `dooc check` continues to validate document sources rather than deployment budgets.

`--compress` also implies `--split` and uses locally installed `ffmpeg` and `ffprobe`. PNG previews use lossless WebP; JPEG/WebP previews use WebP quality 80, and videos use H.264 CRF 23 with AAC audio. Lossy compression affects published previews only: source files and `--download easy` downloads retain their bytes. An already compatible smaller original is kept. Unsupported media, animations, high bit depth, HDR, video alpha, extra tracks, or unavailable encoders produce warnings and preserve the original. `--warnings-as-errors` makes these warnings fatal. Font files are preserved, and active HTML/SVG data URLs retain their isolated context. Authored non-base64 data URLs and unknown embedded MIME types stay inline. Compression cannot guarantee any requested size; exceeding a budget always fails.

Additional assets are written before the entry point is switched. Unrelated files and older content-addressed assets are retained so previous pages remain readable; use a fresh output directory for deployment. Budgets cover the current build's output, not unrelated files or retained files from older builds. The build API returns those additional files in `files` and the total in `bytes`; MCP exposes the same options as `split`, `compress`, `max_file_size`, `max_build_size` and `warnings_as_errors`.

## MCP server

Run the command for your coding agent.

```sh
# Codex
codex mcp add dooc -- dooc mcp

# Claude Code
claude mcp add dooc -- dooc mcp
```

`dooc mcp` serves the current folder, or the folder or manifest you pass to it. Along with the editing tools, it offers dooc's own skills such as `sync` and `import`. If `system.skills` lists a skill with the same name, the project's version is used.

In Codex, type `$dooc` to see the available workflows. The first connection creates [shortcuts for these workflows](dooc-docs/contents/md/web-mcp.md#codex-skills) in `~/.codex/skills/dooc-mcp/`. You can skip this step by setting `DOOC_CODEX_SKILLS=0` in the server environment.

To serve only the project's skills or to choose the transport, start native MCP with `editor run` or `reader run` and pass a workspace folder or manifest. The reader provides read-only access to the publication selected by `--versions` (default `latest`). The editor reads and edits the working files. Use `--reader-plugins` to supply a custom Git origin.

The editor MCP server also starts in a folder without `dooc.yaml`. File tools work immediately, and the first document added with `add_doc` creates the manifest. If the folder contains only `<name>.dooc.yaml` files, pass the one to open. The reader needs a manifest because it serves published documents.

For HTTP, `dooc editor run . --mcp-port 4100` serves the app at `http://localhost:3000/` and MCP at `http://localhost:4100/mcp`. A stdio-only run uses stdin/stdout for protocol messages and stderr for logs. Closing stdin stops the process. The application build commands produce browser HTML. To connect an MCP client to an open browser workspace, see [Web MCP connections](dooc-docs/contents/md/web-mcp.md).

| Native MCP tools | Reader and editor | Editor only |
| --- | --- | --- |
| Pages | `list_docs`, `search_docs`, `read_doc` | `add_doc`, `write_doc`, `move_doc`, `rename_doc`, `delete_doc` |
| Figures | `read_figure` | `add_figure`, `delete_figure` |
| Files | `list_files`, `read_file` | `write_file`, `upload_file`, `update_files` |
| Library and project skills | `list_resources`, `skills` | — |
| Fonts | `list_fonts` | `add_font`, `delete_font` |
| Validation and output | `check` | `build`, `export` |
| Git and history | — | `git`, `history` |

For HTML, call `build` with `{"format":"html"}`. For a source ZIP, call `export` with `{}`. To capture supported remote embeds in a ZIP, call `build` with `{"format":"zip","url_preview":"embed"}`.
