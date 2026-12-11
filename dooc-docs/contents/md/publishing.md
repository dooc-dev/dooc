Choose whether the recipient needs a document snapshot, editable source or a live workspace. Saving in the editor writes source files; it does not publish them.

## Choose an output

| Recipient needs | Use | Result |
| --- | --- | --- |
| A document to read or host | `dooc reader embed` | `build/index.html` |
| The source files as authored | `dooc reader embed --format zip` | `dist/bundle.zip`; remote references stay URLs |
| Editable source with captured remote embeds | `dooc reader embed --format zip --url-preview embed` | `dist/bundle.zip` |
| A live editing or viewing application | [Application hosting](dooc-docs/contents/md/runtimes.md) | One HTML application, or local services with `run` |
| Agent access to a workspace | `dooc editor run --only mcp`, or [Web MCP connections](dooc-docs/contents/md/web-mcp.md) | An MCP connection with the selected access mode and transport |

## Review before sharing

1. Save pending editor changes.
2. Run `dooc check` and fix local content errors.
3. Build the artifact with the URL behavior you intend.
4. Open the output and review navigation, diagrams, records and external dependencies.
5. Share the accepted artifact or hand it to your hosting process.

```sh
dooc check dooc.yaml
dooc reader embed
```

`build/` holds only the reading page, so that folder can be served as it is; `dooc reader embed --format zip` writes archives to `dist/` instead. The embed command writes the selected publication to disk. Use [CI/CD](dooc-docs/contents/md/ci.md) to repeat the validation and artifact steps in a pipeline.

## Browser tab identity

Reader applications and published HTML use the root `document.title` as the browser tab title. Opening a child page, a file preview, or a hash route keeps that document title. A localized `document.sidebar.title` supplies the sidebar label. When the root has no explicit title, the reader uses the available site or root-page title. Editor tab titles identify the active page.

The tab icon and sidebar header share the root `document.icon`. Its light and dark variants follow the browser's appearance in the tab. Favicons embed the compiled SVG, so standalone HTML and static reader assets do not require a separate icon endpoint. Reader navigation and workspace updates replace the tab metadata together with the document. This applies to single-file and split HTML publications and to documents opened by a statically built reader.

## Choose network and file behavior

`--url-preview` controls remote embeds. Local files are always included.

| Choice | Behavior | Suitable for |
| --- | --- | --- |
| Default `--url-preview network` | Keep remote references; the page fetches previews when opened | Content that should stay connected |
| `--url-preview embed` | Capture supported remote embeds during the build | A portable snapshot |
| `dooc reader embed --mode live` | Keep plugin requests live with a host-provided transport | An integrated application with authentication supplied by its host |

Git-hosted child manifests are resolved before `reader embed`, including network mode, and can require Git and network access. Source ZIPs include their referenced files under `dooc-imports/` while keeping authored manifest URLs. Ordinary links remain links. Remote capture has download limits and does not execute a source site's JavaScript or sign in. Network-mode text embeds need the remote server's CORS permission. See [Build output](dooc-docs/contents/md/cli.md#build-output) for exact constraints and failure behavior.

## Choose download behavior

Use `--download easy|normal|block` to select the download controls in reader HTML. The setting applies whether remote content is captured during the build or fetched when opened.

| Mode | Behavior |
| --- | --- |
| `normal` (default) | Hide download buttons; keep normal right-click saving and browser behavior |
| `easy` | Choose pages in the sidebar tree and download HTML or dooc ZIP. Resources and records offer their original files. |
| `block` | Hide download links, suppress context menus, save/print shortcuts and media dragging, hide printed content and request media controls without a download button |

In an easy-download reader, **Download page** opens a floating card. Its footer shows **Cancel**, **HTML** and **dooc ZIP**. Each format saves the pages checked when you click its icon. The icon spins while preparing the file. You can change the selection, start the other format, and use the reader throughout. The card stays open after saving. Drag its title to move it or its lower-right corner to resize it.

HTML with one checked page opens in a compact article view. Two or more checked pages open in the regular offline Reader with a sidebar. A single branch opens at its own page. Separate branches open on a table of contents. The sidebar follows the selected hierarchy and groups linked supporting pages under **References**. Both layouts preserve the active reader appearance, embedded figures and local links. To edit the selection, extract the dooc ZIP and open its `dooc.yaml`.

`block` also restricts embedded HTML frames, prevents pointer interaction inside script-free SVG frames and requests a hidden PDF toolbar. Reading navigation and code-copy controls remain available. Browser menus, native PDF viewers, external destinations and developer tools can still save content. The HTML already contains the material required to display it. For managed Chrome, [DownloadRestrictions](https://support.google.com/chrome/a/answer/7579271?hl=en) and [AllowFileSelectionDialogs](https://chromeenterprise.google/policies/allow-file-selection-dialogs/) are administrator policies. Administrators set these policies in Chrome. ZIP output rejects `--download` because it does not run the reader's controls.

## Integrate a service or agent

Use [Plugins](dooc-docs/contents/md/plugins.md) for service cards inside pages, and [Write a plugin](dooc-docs/contents/md/plugin-dev.md) for the plugin contract. Use [Web MCP and Desktop connections](dooc-docs/contents/md/web-mcp.md) to connect an agent to an open browser workspace.

These are different connections: a plugin supplies content from a service, while MCP exposes selected workspace operations to a client. A standalone document does not acquire either connection merely because it was built from an editable workspace.
