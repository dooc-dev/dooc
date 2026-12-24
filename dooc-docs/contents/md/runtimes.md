Run `dooc editor run` or `dooc reader run` from any directory to choose a workspace in the app. To open the current folder immediately, pass `.`. The editor and reader each use the same interface for every workspace. Passing a path starts a file workspace server. Choosing a folder in the browser uses the workspace Worker. [Workspace sources and permissions](dooc-docs/contents/md/workspaces.md)

## Command structure

```sh
dooc editor run
dooc reader run ./handbook
dooc editor run --repo https://example.com/team/docs.git handbook
dooc reader run --workspace-url wss://workspace.example/
dooc editor build
dooc reader build --split --out ./public-reader
```

| Entry point | Initial workspace |
| --- | --- |
| `dooc editor run`, `dooc reader run --port 4000` | Workspace unselected |
| `dooc editor run .`, `dooc reader run .` | The invocation directory's workspace |
| `dooc editor run ./handbook`, `dooc reader run ./handbook` | The supplied folder or manifest |
| `dooc editor run --only client` | An empty app served on loopback, ready for the user to choose a source |
| Either built application | Workspace unselected unless built with `--workspace-url` |
| `--workspace-url <url>` | Files on the specified server |

Select **Open project → Folder** to open a device folder or a project saved in browser storage. In the editor, choose **New** to start a project or **Clone** for an HTTPS repository. Use `--workspace-url` to connect to a hosted workspace. The reader opens folders with read permission and requires read-only access on a hosted server. Editor presence has its own URL and credentials. [Editor presence](dooc-docs/contents/md/workspaces.md#editor-presence)

## Build output

| Distribution | Editor output | Reader output | How to open |
| --- | --- | --- | --- |
| Portable HTML (default) | `dooc-editor.html` | `dooc-reader.html` | Open the file directly or serve it over HTTP(S). |
| Static site (`--split`) | `dooc-editor/` | `dooc-reader/` | Serve the whole directory from a web server or CDN. |

Both layouts include the browser UI, workspace Worker, fonts and selected viewers. The worker embeds the Rust compiler as WebAssembly. You can move the single HTML file and open a local project offline without serving a separate `.wasm` file. If the browser blocks WebAssembly, the worker reports an error before opening project storage.

The split site loads separate assets. Upload `index.html` and the entire `dooc-assets/` directory to the same location. Each asset URL includes a hash of the release's files, so a CDN can cache it immutably. The site works under a subdirectory. Document bookmarks use URL fragments and reload directly from the static host. Use `--out` to name a fresh HTML file or choose a directory with an available `index.html` filename.

Choose a workspace in the app or set `--workspace-url` at build time to connect on startup. Use `--collab-url` to prefill the editor's presence connection.

```sh
dooc editor build --out editor.html
dooc reader build --split --out public/reader
dooc editor run ./handbook --port 4000
dooc reader run ./handbook --port 4001
```

To distribute a particular document, use `dooc reader embed` for HTML or `dooc reader embed --format zip` for a source archive. [Publication formats](dooc-docs/contents/md/publishing.md)

## Component options

| Option | Effect |
| --- | --- |
| `--only <components>` | Select components using commas or repeated options. HTML builds accept `client` and `web-mcp`. Run also accepts `server` and `mcp`. |
| `--only client` | Browser UI with its workspace Worker. |
| `--only web-mcp` | Browser UI and Worker with in-tab MCP tools. |
| `--only server` | Native file workspace WebSocket service. |
| `--only mcp` | Native MCP service. |
| `--mcp-port <port>` | Start native HTTP MCP on a separate, fixed port alongside the app. |
| `--mcp-transport stdio\|http` | Used alone, start only native MCP. With `--only`, include `mcp` and any other components you need. The default transport is HTTP. |
| `--relay-url <https-origin>` | Enable browser tools and prefill the relay origin. When using `--only`, include `web-mcp`. Pair the workspace in the editor sidebar. |
| `--repo <git-url>` | Open a Git clone and resolve the project path inside it. |
| `--port <port>` | Run on a loopback port from 1 through 65535. The default is 3000. |
| `--client-origin <origin>` | Permit this exact browser origin on the file service. The default is the local HTTP or HTTPS origin. |
| `--tls-cert <pem>`, `--tls-key <pem>` | Serve HTTPS and secure WebSockets. Defaults come from `DOOC_TLS_CERT` and `DOOC_TLS_KEY`. |
| `--reader-plugins <module>` | Load a plugin module for the file services. Native MCP uses its Git origin. |
| `--shared <branch>` | Record shared editing snapshots on this branch. Defaults to the client and file service. |
| `--versions <selection>` | Select reader publications. The default is `latest`. |
| `--viewers standard\|minimum` | Select the standard file viewers or Markdown only. |

A local workspace path opens the frontend connected to the folder. The CLI supplies its file access automatically, including with `--only client` or `--only web-mcp`. Explicit native service settings default to the current folder's manifest when you omit the path. Use `--only` to select components. The editor enables browser MCP by default except in shared editing sessions. The reader's in-tab tools are opt-in and read-only. Run `dooc editor run ./handbook --only server,mcp` to serve that workspace headlessly.

## Run port and paths

Every CLI application opens at `/`. Each document uses its own URL, including documents named `client`, `server` or `mcp`. A folder passed to the CLI uses a WebSocket upgrade at the origin root for disk access, Git and file-change notifications. A folder selected in the browser uses the workspace Worker. The optional editor presence relay has its own address.

Connect to the file service at its root WebSocket URL, such as `ws://localhost:3000/`. For native HTTP MCP, register the separate MCP URL printed at startup.

The two products watch local files for changes. Repository development tasks also reload application code. `mise run docs` and `mise run tmp` serve the editor on port 2000 and the reader on 2001. The development reader uses its read-only connection to preview the working tree. [Development](dooc-docs/contents/md/development.md)

## Separate server and client

```sh
dooc editor run ./handbook --only server --port 3000 --client-origin http://localhost:3001
dooc editor run --workspace-url ws://localhost:3000/ --port 3001
```

Open `http://localhost:3001/`. Build a static client with `--workspace-url` to connect it to the same service. For a reverse proxy in front of a combined app, set `--client-origin` to its public HTTP(S) origin. Preserve the browser's Origin header and forward a loopback Host header to the file service. HTTPS clients use secure WebSockets.

## MCP connections

```sh
dooc editor run --mcp-transport stdio ./handbook
dooc reader run --only mcp --port 4000
dooc editor run ./handbook --port 3000 --mcp-port 4100
```

An editor process that runs only MCP can start in a folder without `dooc.yaml`; the first added document creates it. A stdio-only process uses stdin/stdout for MCP and stderr for logs. It opens no port and ignores the HTTP TLS environment defaults. An explicit client or workspace service can share the process and open a loopback HTTP port. Closing stdin releases the services. A standalone HTTP MCP process serves `/mcp` on its selected port. A combined run such as `--only web-mcp,mcp` prints the separate MCP URL and chooses an available port unless given `--mcp-port`. HTTP MCP accepts local requests without an Origin header or with the matching HTTP origin. Both transports enforce the product's workspace permissions.

Browser extensions can invoke tools on an active browser workspace. A terminal client can pair through Desktop or a hosted relay. [Web MCP connections](dooc-docs/contents/md/web-mcp.md)
