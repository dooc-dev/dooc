The editor publishes tools for its active workspace directly to WebMCP-capable browser extensions. Build the static site and serve the output directory over HTTPS.

```sh
dooc editor build --split --only web-mcp --out ./public-editor
```

Open a local folder, create or reopen a browser workspace, or clone a Git repository in the editor. A compatible extension can then discover tools such as `search_docs`, `read_doc` and `write_doc` in the tab. Writes go to the same workspace as edits in the UI. Deleting a page shows the editor's review of the affected files and references. Switching workspaces replaces the tools in the tab. A historical version publishes read tools only.

In the left sidebar, select **MCP connection** beside **Page layout**. A check mark shows the current mode. **On** is the default and registers WebMCP tools for the active workspace. **Off** withdraws the tools and stops relay connections in this tab. **Relay** withdraws in-tab tools and shows connection settings in the same menu. Enter the relay origin, select **Workspace** and choose **Connect relay** to authorize the connection. The browser remembers this setting. A separately started HTTP or stdio MCP service runs independently.

Browser registration uses the [WebMCP API](https://developer.chrome.com/docs/ai/webmcp) when the browser makes it available. During Chrome's origin trial, publishers can enroll their site and developers can enable the WebMCP testing flag locally. The browser and extension must both support WebMCP. Use `--only client` to distribute a browser editor without MCP. A reader built with `--only web-mcp` publishes read tools.

From a source checkout, `mise run tmp` serves a disposable copy of the handbook with WebMCP in both the editor and reader. The editor publishes editing tools and the reader publishes read tools. A CLI editor also exposes in-tab tools for its local project by default. Use `dooc reader run ./handbook --only web-mcp` for read-only tools on a CLI reader.

## Terminal connections

A terminal MCP client can reach the same open browser workspace through a hosted relay. End users run Claude Code and open the website.

Both network connections use HTTPS. Claude Code uses Streamable HTTP at the relay's `/mcp` endpoint. The browser receives work through bounded HTTPS long polls and posts results back. WebSocket is not required. The relay runs independently of the application. Its `/mcp` endpoint can use a different port or domain from the UI.

For local development, start the two processes in separate terminals. Set `DOOC_MCP_RELAY_SECRET` in the relay's environment as described below.

```sh
dooc relay --port 4100 --public-url http://localhost:4100 --client-origin http://localhost:3000
dooc editor run --relay-url http://localhost:4100
```

Open `http://localhost:3000/`, choose a browser workspace, then pair it in **MCP connection → Relay**. The terminal MCP client uses the registration command for `http://localhost:4100/mcp`.

```mermaid
flowchart LR
    Claude[Claude Code] <-->|MCP over HTTPS| Relay[Hosted relay]
    Relay <-->|HTTPS long poll and POST| Browser[Static dooc web application]
    Browser <-->|postMessage| Worker[Workspace Worker]
```

## Desktop connections

Relay is a built-in dooc feature, started with `dooc relay --stdio` for local MCP hosts. It serves both editor and reader browser workspaces. The Desktop extensions bundle the same implementation generated from the dooc source tree, so users do not install dooc separately. There is no separately published relay package.

```mermaid
flowchart LR
    Desktop[Desktop MCP host] <-->|stdio| Local[Loopback relay]
    Local <-->|HTTP long poll on 127.0.0.1| Web[Static dooc application]
    Web <-->|postMessage| Worker[Workspace Worker]
```

Build a Desktop-compatible site without a hosted relay:

```sh
dooc editor build --split --only web-mcp --out ./public-editor
```

Install the Desktop integration once. Ask the assistant to connect to the site's URL. Its `connect_browser` tool returns a private connection link with a temporary loopback port and browser-only credential. Open that link on the same computer, select a workspace, and click **Connect Desktop** in the MCP menu. Grant browser local-network permission when prompted. Read-only access is the default; the assistant requests `read_only: false` only for user-requested edits.

The browser removes the credential fragment from its address bar before opening the workspace. Desktop credentials are kept in memory, not saved by the Web client. The listener accepts only the chosen website origin, and its public pairing endpoint is disabled. No publisher relay, user terminal command, manually started process, or dooc installation is needed on the Desktop machine. Claude's `.mcpb` uses its bundled Node runtime; a Codex native plugin artifact includes its runtime. The Codex source checkout uses Node.js 22 or later for development.

Each Desktop MCP process owns one workspace connection. A new `connect_browser` call replaces the previous connection; distinct Desktop sessions use distinct ports. Keep both the tab and Desktop session open. Request a new connection link after reloading the page or restarting Desktop. Cloud-hosted execution cannot use the user's loopback listener. Browser permission and mixed-content policies vary, so supported browsers need platform testing.

The integration sources live in the private `dooc-dev/dooc-extension-claude-desktop` and `dooc-dev/dooc-extension-codex-desktop` repositories. Each repository includes a generated `server/relay.mjs` from dooc. Run `pnpm run build:relay` in the dooc source tree to generate `dist/mcp-relay.mjs`, then update the bundled file and run the extension tests. The implementation is maintained only in dooc; the extension repositories own host packaging and settings.

## Hosted deployment

The publisher runs the relay once, independently of the static files. A static host alone cannot receive MCP POST requests or connect those requests to an open browser. HTTPS may terminate at a reverse proxy or at the relay using a certificate and key.

```sh
# Set a persistent random secret in the hosting environment, not in the web build.
export DOOC_MCP_RELAY_SECRET="<at-least-32-random-characters>"
dooc relay --public-url https://relay.example.com --client-origin https://example.com --port 3000

# Build the files served by example.com.
dooc editor build --split --only web-mcp --relay-url https://relay.example.com --out ./public-editor
```

The relay listens on loopback by default. Forward HTTPS traffic to its HTTP listener and preserve the public Host header. For direct TLS, pass `--tls-cert <pem>` and `--tls-key <pem>` together; `--host <address>` selects the listening address. The proxy must allow long polls of at least 30 seconds and tool requests of at least 65 seconds. There is no WebSocket upgrade or SSE buffering requirement.

Use `reader` instead of `editor` for a read-only Worker and tool catalog. `--only web-mcp` includes the browser UI, Worker and in-tab tools. In the editor, `--relay-url` prefills the relay address. A new pairing requires confirmation in **MCP connection**. The reader has no sidebar control for pairing. The relay URL is public configuration. Credentials are created after deployment and are never embedded in build output. HTTPS is required except for loopback HTTP during development.

## Connecting through a hosted relay

Open a workspace in the editor and choose **MCP connection → Relay** in the left sidebar. Enter the relay URL, check the selected **Workspace** and choose **Connect relay**. The relay issues separate browser and MCP credentials for that workspace. Run the displayed command in your terminal.

```sh
claude mcp add --transport http dooc https://relay.example.com/mcp \
  --header "Authorization: Bearer <workspace-token>"
```

The displayed command is for Claude Code. Codex and OpenCode read the token from an environment variable, so set `DOOC_RELAY_TOKEN` to the token from that command before starting either client.

```sh
codex mcp add dooc --url https://relay.example.com/mcp \
  --bearer-token-env-var DOOC_RELAY_TOKEN
```

For OpenCode, add the server to its configuration file.

```json
{
  "mcp": {
    "servers": {
      "dooc": {
        "type": "remote",
        "url": "https://relay.example.com/mcp",
        "oauth": false,
        "headers": { "Authorization": "Bearer {env:DOOC_RELAY_TOKEN}" }
      }
    }
  }
}
```

For browser workspaces, the browser retains the connection credentials for this site, relay, workspace and access mode. In **Relay** mode, reopening the project reconnects it automatically. Server workspaces require a new pairing after reload. For a local folder, use the browser's folder picker and grant access.

The first version uses an accountless, workspace-scoped bearer credential. A shared anonymous URL cannot identify the correct user's workspace. OAuth and account management are outside this implementation. Treat the copied command as a credential and keep it out of repositories and shared logs. Disconnecting stops browser execution and removes the saved pairing; reconnecting creates a new pairing. Rotating the relay secret invalidates all existing credentials.

## Responsibilities and failure behavior

| Component | Responsibility |
| --------- | -------------- |
| Relay | Authenticate both sides, answer MCP initialization and tool discovery, route each call to its paired browser, enforce deadlines and bounded queues |
| Browser connector | Restore an enabled pairing, receive work over HTTPS, call the selected Worker, post the result, and show connection status |
| Workspace Worker | Validate tool arguments, enforce read-only access, serialize operations with UI edits, resync storage, and persist changes |

A pairing stays attached to one workspace. Changing the active editor pane does not retarget it. Only one browser tab may execute a pairing at a time; another tab waits until the previous connection releases ownership or expires.

MCP initialization and tool discovery work without an online tab. Tool calls fail clearly while the workspace is offline. Each call has a deadline. Delivered calls are not replayed after a lost response, reconnect, or relay restart; a failed write may already have completed, so read the current content before retrying it. Pending requests and results are transient and are not stored as document copies. The relay can see the requests and results it forwards.

The relay enforces these limits. Each row is a record that a test compares with the constant in the code.

![Relay limits](dooc-docs/contents/json/limit.schema.json?view=table&fields=name,value,unit,when_reached&sort_by=value&filter.area=Web%20MCP%20relay)

Pairing needs no account, so anonymous clients can use up the relay's connections. Limit requests per client address at the reverse proxy.

One relay process holds the active connections; multiple replicas require routing a pairing to the same process and are not supported by this initial deployment. Keep the signing secret stable across restarts to preserve registration; in-flight requests are still lost.

WebMCP and the native MCP service share tools for documents, figures, files, font listing and removal, validation, and source export. Building, Git and history operations, external font imports, and importing figures from a filesystem path require the native MCP service. Figure text and file uploads remain available. Reader MCP rejects mutations in the Worker as well as at the relay.

An open tab is not an always-running server. Browser suspension, tab discard, closing the page, or device sleep makes the workspace unavailable. Reconnection resumes future requests; it does not resume an interrupted mutation. Service Workers do not remove this lifecycle restriction.

## Project skills

The [dooc handbook](README.md) publishes these skills at `https://mcp.dooc.dev`. Your coding agent reads the instructions from the server and applies them in your local project. To check the connection, ask the agent to call the dooc `skills` tool with `{"action":"list"}`. [Choose a starting point](dooc-docs/contents/md/code-and-docs.md#choose-a-starting-point) based on the docs and implementation you have.

| Skill | When to use it |
| --- | --- |
| [`sync`](dooc-docs/contents/skills/sync/SKILL.md) | Start here to reconcile code and docs for a feature and verify that they agree. |
| [`struct`](dooc-docs/contents/skills/struct/SKILL.md) | Once they agree, use a dooc record, schema or file embed to [share a definition](dooc-docs/contents/md/code-and-docs.md#share-a-rule-with-struct) with an application or infrastructure plan. |
| [`import`](dooc-docs/contents/skills/import/SKILL.md) | Bring existing guides into dooc without moving or rewriting them. |
| [`code-docs-diff`](dooc-docs/contents/skills/code-docs-diff/SKILL.md) | Review docs and code at one snapshot. Get a read-only semantic diff in Markdown or JSON. |
| `d2c` | **Docs to code.** Change the implementation and tests to match the documented behavior. |
| `c2d` | **Code to docs.** Update the docs and `dooc.yaml` to explain the verified behavior to readers. |

To use the same skills without the hosted server, register the installed CLI. The skills come with it, next to the tools for your own workspace.

```sh
claude mcp add dooc -- dooc mcp
```

Claude Code then offers `/dooc:sync`. A skill listed in the project's `system.skills` replaces the bundled one with the same name.

Slash commands vary by client. With [MCP skills enabled in Claude Code](https://code.claude.com/docs/en/mcp#find-and-call-mcp-skills-by-name), run `claude mcp add --transport http dooc-skills https://mcp.dooc.dev` to register the server as `dooc-skills`, then run `/dooc-skills:sync`. Type `/` to see the available commands.

If the agent cannot find the skill, give it this prompt.

> Use the dooc MCP `skills` tool to read `skill://sync/SKILL.md` and follow it in this repository.

The agent stops after verifying agreement. To share a rule that still has two definitions, follow up with a separate request.

> Read `skill://struct/SKILL.md` with the dooc MCP `skills` tool. Apply it to the default retry limit in the payment service and guide.

The skill includes a [worker capacity example](dooc-docs/contents/skills/struct/assets/workers/capacity.md). To inspect it over MCP, get the `struct` file list and read `skill://struct/assets/workers/dooc.yaml` and its sibling files. Open a local copy of the example to try changes.

### Codex skills

Register the installed CLI once.

```sh
codex mcp add dooc -- dooc mcp
```

Start Codex in your project. On the first connection, `dooc mcp` creates user skills in `~/.codex/skills/dooc-mcp/`. Type `$dooc` to browse them. You can also pick a workflow directly with `$dooc-sync`, `$dooc-import`, `$dooc-struct`, `$dooc-code-docs-diff`, `$dooc-d2c` or `$dooc-c2d`.

```text
$dooc-code-docs-diff Compare the retry policy in the guide with the payment service.
```

Each shortcut reads the current instructions from the dooc MCP server. A project can override a workflow through `system.skills`. Project files stay in the workspace. If a shortcut is missing, check `/mcp` for a working dooc connection and restart Codex to refresh its skill list.

dooc preserves existing files. If you use a custom Codex home, pass its absolute path to the server with `codex mcp add dooc --env CODEX_HOME="$CODEX_HOME" -- dooc mcp`.

To use MCP without creating shortcuts, register it with `codex mcp add dooc --env DOOC_CODEX_SKILLS=0 -- dooc mcp`. Disabling registration or running `codex mcp remove dooc` leaves existing shortcuts in place. To remove them, delete the generated skill folders under `skills/dooc-mcp/` after checking for your own edits.

### Compare code and docs

Ask your coding agent to review a feature or a pull request before deciding what to change. For example, run `/dooc-skills:code-docs-diff` in a client that supports the command, or send this prompt.

> Read `skill://code-docs-diff/SKILL.md` with the dooc MCP `skills` tool. Use it to compare the retry policy in our guide with the payment service. Check the defaults and failure cases in both directions.

The agent reports conflicts, documented behavior missing from the code and implemented behavior missing from the docs. For example, the guide promises three retries. The service stops after three attempts including the first, so it retries only twice. The report cites both sources and lists unverified claims separately. The review leaves the project unchanged and works without a `dooc.yaml`.

In [editor chat](dooc-docs/contents/md/llm.md#choose-the-context), a workspace that lists this skill in `system.skills` can attach it with `$code-docs-diff`. Include both sides in the message, using paths from your workspace.

```text
$code-docs-diff Compare the retry policy in /guide/payments.md with /src/index.mjs
```

### Publish your own skills

`system.skills` publishes Agent Skills authored and stored by the user for the selected dooc project. The selected `dooc.yaml` or `<name>.dooc.yaml` owns the list. Paths are relative to that manifest's folder. An omitted or empty list publishes no project skills. There is no implicit discovery of user-home skills or skills declared by included manifests. Only `dooc mcp` adds the skills bundled with dooc.

```yaml
system:
  skills:
    - .agents/skills/review-docs/SKILL.md
    - .agents/skills/write-docs/SKILL.md
document:
  title: Project handbook
```

The editor's **Library → Skills** view lists these configured skills with a dedicated icon, search, expandable instructions, and source links. Enable `skills` in `system.library` if the project restricts its Library views. A `document.library: skills` page also includes the view in published HTML.

Each configured path identifies a `SKILL.md` inside its own skill directory. `.agents/skills/<name>/` is the recommended location; a normal project directory such as `skills/<name>/` also works. The file follows the [Agent Skills specification](https://agentskills.io/specification), with `name` and `description` in YAML frontmatter and Markdown instructions after it. The name must match the directory name, and names must be unique within the selected manifest. Other frontmatter fields are preserved.

Document tools retrieve the project's information. Skills tell an agent which information to retrieve and how to apply it: use a document as a review checklist, follow the project's development conventions, or assess a change against a documented policy. The skill tools discover and deliver those instructions; the agent then uses the existing `list_docs`, `search_docs`, `read_doc`, and `read_file` tools to load the current source material. For example, a project's `review-docs/SKILL.md` can contain:

```markdown
---
name: review-docs
description: Review changes against this project's checklist and development conventions.
---

1. Use dooc's read_file tool to read contents/md/review-checklist.md and contents/md/development-conventions.md.
2. Evaluate the proposed change against those documents.
3. Report each checklist result with evidence, and identify missing information.
```

Paths passed to document tools are project-relative. Paths to a skill's bundled supporting files are skill-relative and use `resources/read` or the `skills` tool. This lets project documents remain the source of truth while the skill supplies the procedure for using them.

The skill directory is the publication boundary. Its supporting references, scripts, and assets are available on demand; scripts are transferred as files. Paths outside the project or skill directory, symlinks, and special files are rejected. Git-ignored files and hidden supporting files are excluded. Missing, ignored, or invalid configured `SKILL.md` files are configuration errors. No skill code executes while listing, reading, checking, or exporting a project.

The MCP interface follows the [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview): `skills/list` returns metadata and complete file manifests with SHA-256 digests and byte sizes, `skills/get` retrieves one entry, and `resources/read` returns a file using a URI such as `skill://review-docs/SKILL.md`. Relative references resolve within that skill directory. Standard resource listing exposes the configured entry files. All dooc MCP services support MCP 2026-07-28, which Claude Code requires for skills, and keep answering clients that start with `initialize` (2025-11-25 and earlier). The read-only `skills` tool provides `list`, `get`, and `read` actions for clients using the existing tool interface. The native MCP service, browser Worker, and relay connections use the same operations and the same project scope. Automatic skill activation depends on the client's Skills support.

Manifest edits retain the configured paths. Automatic file restructuring preserves skill directories and their owning manifests; file operations cannot split or relocate a configured skill. To relocate one, update its paths and configuration together. Source ZIPs include the complete published skill directories, preserving their paths and bytes. Skills in locally included manifests are also preserved in source ZIPs, so each included project remains usable on its own; they are exposed over MCP only when explicitly configured in the selected manifest. Each skill is limited to 512 files, 16 MiB of content, and 32 directory levels; relay messages retain their existing 8 MiB limit. The implementation reaches manifest parsing and serialization, file operations, source exports, configuration checking, the shared MCP catalog and dispatcher, and their tests. Existing project-path validation remains in place for other content.

## References

- [Claude Code remote MCP and bearer authentication](https://code.claude.com/docs/en/mcp)
- [Codex MCP setup](https://developers.openai.com/codex/mcp/)
- [OpenCode MCP setup](https://opencode.ai/docs/mcp-servers/)
- [MCP Streamable HTTP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [Browser fetch requests](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch)
- [Browser page lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)

- [Claude Desktop MCP bundle format](https://github.com/modelcontextprotocol/mcpb)
- [Codex local MCP plugins](https://developers.openai.com/plugins/deploy/desktop-only)
