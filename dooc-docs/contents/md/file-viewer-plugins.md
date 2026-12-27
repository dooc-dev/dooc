dooc selects a file viewer by extension and assigns one browser `File` to its Web Component. Standard viewers shipped with dooc and trusted viewers installed from the Marketplace use the same contract.

## Minimum and standard readers

Start a minimum reader with `dooc reader run --viewers minimum` or build its publication with `dooc reader embed --viewers minimum`. Its one bundled viewer handles `.md` and `.markdown`. It renders headings, paragraphs, emphasis, links, lists, quotations, Markdown tables and literal code. When it parses `![]()`, it records the target and caption as an embed reference. dooc owns the reference's manifest and source location and resolves it using the document's existing access, language, theme and draft rules.

For example, open a page containing `![Floor plan](assets/floor.png)`. The minimum reader shows **Floor plan** as a source link, or as a text label when access settings prevent linking. An empty caption uses the filename. The reader can display this fallback without fetching or decoding the image for preview.

The standard distribution ships additional components and a default map that preserves the existing file displays. On the same page, dooc selects the image component and gives it `floor.png`. These assignments can be changed while the document is open.

Reinstalling an identical standard component from its ZIP preserves the displayed content, including the Markdown reader's headings, folds and embedded files.

| Files | Standard viewer responsibility |
| --- | --- |
| PNG, JPEG, WebP, GIF and SVG, including `.drawio.svg` | Display the selected image and preserve SVG isolation. |
| Video, HTML, PDF and DXF | Play media or display the document or drawing. Active HTML keeps its isolated frame. |
| MP3, WAV, FLAC, OGG, OGA, M4A and AAC | Adjust playback speed, seek on a waveform and loop an excerpt. Ogg video has video controls. |
| TTF, OTF, WOFF and WOFF2 | Try a text specimen at different sizes and variable font settings. |
| Lottie | Change playback speed, step through frames and inspect nested compositions, layer timing and parents. |
| GeoJSON, GPX, KML and KMZ | Show or hide features on an offline map, inspect KML folders and follow elevation profiles. |
| ICS | Browse events by month, inspect recurring dates and filter the agenda. |
| PSD and PSB | Browse layer groups, hidden layers and the saved composite. |
| GLB, glTF, FBX, BLEND, OBJ, STL, PLY, DAE, 3MF, 3DS, DRC, USD, USDA, USDC, USDZ, AMF, VRML, WRL, VTK, PCD, XYZ and VRM | Explore a local model and its scene hierarchy with the bundled `dooc-model-viewer`. VRM uses its glTF geometry. |
| CSV and TSV | Draw a table from the file. A Markdown table written in the page is ordinary Markdown. |
| Source code, plain text, JSON, YAML, TOML and XML | Display source and provide format-specific tools such as highlighting or the OpenAPI view. |
| Mermaid, `.graphth`, `.schemath`, `.callouth` and `.termth` | Render the diagram, callout or term from its source. |
| Registered Subformat record files | Draw the selected record's body. dooc owns the schema, record index, board controls and edits. |

Shipped viewers work on the first open, including offline. [File embeds](dooc-docs/contents/md/embeds.md) and [Diagrams and blocks](dooc-docs/contents/md/blocks.md)

## Editing and viewing

The [Catalog](dooc-docs/contents/md/catalog.md) includes a working example for every standard viewer. When you expand an embedded text file in the editor, you can change the source and see the result before saving. Try moving a waypoint in a GPX track or rescheduling a meeting in an ICS calendar.

dooc opens recognized GeoJSON, Lottie and OpenAPI descriptions in their matching views automatically. Other JSON opens as source code. Select **JSON** or **YAML** in the header to read the source.

Binary files and archives keep their original bytes. To change a Blender scene, a Photoshop layer or a font, save the file with its authoring tool. Controls in dooc affect only the preview. Trying a different font weight, selecting a layer or moving a camera never updates the asset.

## 3D models

[Blender projects](dooc-docs/contents/md/catalog/blend.md) show mesh surfaces, object transforms and basic material colors at rest. Browse collections and transform parents separately in the active scene. An object can belong to more than one collection. The viewer skips scripts, external data, textures and animation in these projects. Some modifiers and procedural details require Blender.

Embed a model with `![Assembly](assembly.glb)`. The standard editor and reader include the viewer, its decoders and the UI font. Rendering needs WebGL 2. Drag the model to orbit, scroll to zoom, or double-click to reset. Select an axis beside the grid button to align the view. Hold and drag that axis to rotate around it. The timeline plays the first animation or one turn of a static model.

For external textures and buffers, put one model and its referenced resources in a ZIP with the original relative paths. Assign `zip` to `dooc-model-viewer` in **Plugins → File viewers** to open these archives. This choice applies to all ZIPs in that workspace. The viewer limits the unpacked archive to 256 MiB. Ordinary ZIPs have no 3D association by default.

## How dooc selects a viewer

dooc owns the map from a file's final extension to a viewer name. Keys are lowercase and matching ignores case. This example maps two Markdown extensions, two image extensions and two custom extensions to three components.

```json
{
  "md": "markdown",
  "markdown": "markdown",
  "png": "image",
  "jpg": "image",
  "note": "text-quote",
  "quote": "text-quote"
}
```

For each whole-file preview, dooc looks up the extension and finds the active component by name. Once the file is available, it creates the element, sets **`element.file = file`** and connects it to the page. The extension is a lookup key inside dooc. The component's sole input is the file. A missing entry, an unknown extension or an unavailable viewer uses the caption or filename fallback. Restoring a shipped viewer means mapping the extension to that component again. All locations retain the file reference so a map change takes effect on screen.

## Project viewers

Set the default file viewer and any alternate views under the extension in `dooc.yaml`. Both settings are optional.

```yaml
system:
  format:
    note:
      viewer: summary/
    json:
      inline_viewers:
        - name: Summary
          svg: summary/icon.svg
          path: summary/viewer.js
        - name: Record
          path: dooc:record
    data:
      viewer: dooc:table
```

Open `sample/examples/file-viewers` in the dooc repository to try this configuration. After approval, the first component displays a whole `.note` file and opens **Summary** for JSON objects with a title. The second component opens **Record** for objects without a title.

| Source | Example | Resolution |
| --- | --- | --- |
| Shipped viewer | `dooc:table` | Use the viewer bundled with this distribution. |
| Project file | `./views/summary.mjs` | Resolve the path relative to the declaring manifest. |
| Project folder | `views/summary/` | A trailing slash selects `viewer.js` inside the folder. |
| GitHub file | `https://github.com/owner/repo/blob/main/views/summary.js` | Read a public file from GitHub. A raw URL on `raw.githubusercontent.com` also works. |
| GitHub folder | `https://github.com/owner/repo/tree/main/views/summary` | Read `viewer.js` in that folder. |

For local or GitHub sources, supply a single UTF-8 browser ES module (`.js` or `.mjs`, up to 16 MiB). Bundle dependencies into the file and export an `HTMLElement` subclass as its default export. The component receives the same `file` property as a packaged viewer. Use a commit ID in place of `main` to point to a particular GitHub revision.

`viewer` selects the primary component for a whole file or rich fence. A personal extension mapping, including **Source link**, takes priority. Choose **Use project default** and **Apply** to clear that override. An included manifest can supply its own settings. Without an approved component, the reader uses its usual preview or source link.

`inline_viewers` lists views in priority order. Each entry has a display `name` and a component `path`. Add `svg` for a monochrome SVG file relative to the declaring manifest. Bundled viewers have their own icons. A project SVG overrides the bundled icon. Other components show just the name when no SVG is supplied. A path string such as `summary/viewer.js` is also valid and gets its label from the path.

dooc automatically opens the first enabled and approved view that accepts the input. An optional static `matches(file)` can return a boolean or a promise. Without it, the viewer accepts all files of that format, so put general viewers last. A failed import, a rejected check or a false result lets the next entry try. If no project view matches, dooc tries installed views and then built-in detection. If none matches, the primary view remains visible.

Use the buttons above the file or code block to switch views. For example, select **Map** to explore the features in a GeoJSON document, then **JSON** to read the coordinates. Each button appears only when the viewer can open the content. The frame keeps its height when you switch views, so you can scroll within it or expand the preview without losing your place in the page. Archives such as ZIP, KMZ and dotLottie open in their regular file viewer.

Ordinary fences use language aliases such as `typescript` for the `ts` setting. The collection flag `codeblock` has no effect on display priority.

### Review a component

1. Open **Plugins → File viewers → Project viewers**. Select **Review viewer** to read the file or fetch the GitHub module.
2. Check the extension, source, SHA-256 digest and JavaScript. **Trust and enable** runs the module with the reader's access to the workspace. Only approve code you trust.
3. Use **Review update** to fetch a new copy. The browser keeps the approved copy for offline use and retains it if the new module fails to import. **Revoke approval** removes the selection and stored copy for that declaration.

Approval is specific to this browser, workspace, manifest, extension, role and source. Approve the same file separately for each use. Editing the module on disk or changing a GitHub branch leaves the approved copy in place. Editing the file being viewed still refreshes the preview. A source archive includes referenced local modules. Published HTML uses the distribution's standard mappings and omits project viewer declarations and approvals.

## Where the viewer appears

| Location | What the viewer draws | What dooc owns |
| --- | --- | --- |
| Markdown page or whole-file embed such as `![](notes/meeting.note)` | The selected document or embedded file | Path resolution, caption, accessible label and source link |
| Library, file detail page or file link preview | The preview for that file | File list, search, filters and navigation |
| Subformat | The body of an individual record card when the extension is a registered Subformat | Record parsing, schema validation, references, collection layout, editing and saving |
| **Open in new tab** in the editor or reader | An independent instance of the selected viewer | The original workspace, file updates and viewer selection |

Nested Markdown embeds use the same lookup. The host resolves each target against its owning manifest. A reference that would repeat a file in the active embed chain stops at its source link.

Keep the original dooc tab and workspace open for live updates. When the file changes, dooc creates a new component, assigns its `file` before connection and disconnects the previous instance. A viewer can release resources in `disconnectedCallback()`. Both shipped and installed viewers receive these updates automatically. An inline fence opens with a snapshot of its source because it has no file on disk.

### Explicit views and inline sources

- A line range such as `#L1-L3` requests a literal source excerpt. dooc selects the requested lines and retains the link to the original file. Whole-file components receive the complete file bytes.
- For CSV and TSV mapped to the standard table viewer, `#H` selects its header-row component. That component receives the original file. For a custom mapping, the selected viewer receives the same whole file as it would without the fragment. An absent mapping leaves the source link.
- An ordinary fence displays literal code and can offer [inline views](#inline-views). For rich fences such as `mermaid`, `graphth`, `csv` or a dotted Subformat label, dooc wraps the fence body in an in-memory `File`, such as `inline.mermaid`, and uses the same map as a file embed. The enclosing page owns the caption and source location. An unmapped rich fence shows its literal source. Inline input creates no workspace file or board record.
- A schema embed selects a collection. The host implements filtering and sorting and routes each record card body as a file. Schema checks, references and saves operate on the source even when a component is missing or replaced. Service URLs that resolve to live cards continue to use the service-plugin contract.

## Package and component contract

The distribution can register a shipped viewer directly from its browser module. A Marketplace viewer ZIP contains a root `package.json` and a bundled browser ES module. The package name identifies the viewer across releases. The `dooc.fileViewer` flag identifies the entry as a browser viewer. dooc keeps file type associations in its own map, independently of the package and the Marketplace catalog.

```json
{
  "name": "text-quote",
  "version": "1.0.0",
  "type": "module",
  "main": "viewer.js",
  "dooc": { "fileViewer": true }
}
```

The entry module exports an unregistered `HTMLElement` subclass as its default export. Before connecting the element to the page, dooc assigns its input, a standard browser `File`, or a `URL` for a [claimed domain](#url-domains). Its name is the basename and its contents are a snapshot of the file bytes. A text viewer can call `file.text()` and a binary viewer can call `file.arrayBuffer()`. The editor supplies the current draft when one exists.

```javascript
export default class TextQuote extends HTMLElement {
  async connectedCallback() {
    const quote = document.createElement("blockquote");
    quote.textContent = await this.file.text();
    if (this.isConnected) this.replaceChildren(quote);
  }
}
```

dooc owns custom element registration. It gives each package revision a distinct internal tag and reuses that definition for all files displayed with the revision. The bundle must leave registration of the exported class to dooc and avoid fixed global names for elements it needs to replace. A fresh element receives the current `File` when either the selected viewer or the file contents change. Components release their listeners, observers and timers in `disconnectedCallback`. The old tag definition lasts for the lifetime of the page.

### Inline views

A packaged viewer can also register an inline view. In the package manifest, declare its label, formats and an optional monochrome SVG icon.

```json
{
  "dooc": {
    "fileViewer": true,
    "inline": {
      "label": "Compose services",
      "formats": ["yaml", "yml"],
      "icon": "compose.svg"
    }
  }
}
```

dooc checks the format and lets the viewer validate the content in an optional `static matches(file)`. The viewer bundles any parser it needs. A matching view gets a labeled button beside the copy button of a code block or in the corner tools of another file preview. Ordinary fences are included, using their language as the format.

```javascript
export default class ComposeView extends HTMLElement {
  static async matches(file) {
    return /^services:/m.test(await file.text());
  }
  async connectedCallback() {
    this.textContent = await this.file.text();
  }
}
```

Copy and download keep using the source. When the input changes, dooc checks the matches again. Publications use the bundled viewers available in the export. Personal installations stay in the reader.

### URL domains

List exact domains in `dooc.domains`, such as `["github.com"]`, to display their URL embeds. The element receives a `URL` in `element.url` instead of a file, and dooc does not fetch it. Each domain has one handler. If two viewers declare the same domain, neither is used until you choose one under **Plugins → File viewers**. A claimed domain is not passed to service plugins; choose **Service plugin or link** to give it back.

## Marketplace installation

Open **Plugins → File viewers** in the Dev card, or **Plugins** in the reader's page controls. Each row lists the viewer and its assigned extensions. Enter an extension, choose a viewer or **Source link**, and select **Apply**. **Disable** affects every assignment to that viewer in this workspace. **Restore bundled viewer** removes an installed replacement and brings back the shipped version.

Use **Add plugins** to install a local viewer ZIP. Open **Marketplace → Load catalog** to see the catalog included with this reader. Choose **Download ZIP** to save a plugin, or **Install** to load that release. To use another catalog, enter its HTTPS URL. The main package exports the catalog at `@dooc-dev/dooc/viewers/catalog.json` and archives such as `@dooc-dev/dooc/viewers/table.zip`. The SDK build includes the same viewer implementations at `@dooc-dev/dooc-plugin/viewers/*`. Build them from a checkout with `pnpm build` and `pnpm build:plugin`. [Build a plugin](dooc-docs/contents/md/plugin-dev.md#package)

The Marketplace catalog is a JSON array. Each release lists its package `name`, `version`, ZIP `url` and lowercase hexadecimal `sha256` digest. Relative ZIP paths resolve against the catalog URL, so the catalog and ZIPs can be hosted together. External catalogs and downloads use HTTPS. The built-in catalog also works on dooc's own local HTTP server. **Install** authorizes the selected release as trusted browser code. Before activation, dooc checks its digest, the ZIP size and paths, the package name and version, and the module export. A failure reports its reason and leaves the current release active.

The reader stores the workspace's map and the installed releases separately in the user's browser. The user can assign a viewer when installing it or edit the map later. One viewer can serve several extensions. This applies to folders opened through the workspace server or in the browser, including read-only workspaces. Installing or updating a release requires a user action.

The viewer entry executes in the reader page with the page's DOM and browser permissions. The `File` property defines the data dooc supplies. A service-plugin loader must route or reject a viewer package without importing its code in Node. Sandbox packages follow their own execution and display contract. [Plugin architecture](dooc-docs/contents/md/plugin-architecture.md)

## Hot swap

| User action | Required result in the open reader |
| --- | --- |
| Install a viewer | Show the new viewer for every open file that already maps to it. |
| Change a map entry | Replace matching previews in place and give each its current file. Clearing an entry shows its source link or label, even when a viewer for that format ships with dooc. |
| Update a viewer | All entries pointing to the active viewer use the new revision together. The map continues to name the same package. A disabled viewer stays disabled. |
| Disable or remove a viewer | Affected references show their source links or labels until the viewer is available again or the user changes the map. |
| Reopen the workspace offline | Use the installed bytes and saved selection. Contact the Marketplace only to obtain catalog information or a release. |

Import and register the candidate under its package digest before committing the new release. A failure in download, validation, import, registration or storage must leave the previous release and live display intact. Before replacing an element after asynchronous work, dooc checks the current map entry, active release and file revision. A viewer that cannot decode one file reports that error in its own preview.

A successful swap replaces only the affected viewer instances and gives each one its current file again. Navigation, scroll position, Library filters and editor drafts belong to dooc and survive the swap. State private to a replaced component starts fresh.

## Publication and printing

The publication uses the viewers and mappings selected for its distribution. A standard export preserves the available static representations of its selected formats, including images and diagrams, for printing and reading with JavaScript disabled. Format-specific static rendering belongs with the trusted format implementation. A minimum export uses Markdown and the same caption or filename fallback. Single-file and split HTML include the assets needed for their selected views under the existing offline and download policies.

Personal Marketplace installations and trust grants stay in the user's reader. Building or opening an export never downloads or executes a personal viewer on someone else's behalf.

## Acceptance cases

- Open the same Markdown page in the minimum and standard readers. Include a heading, a Markdown table, a literal code fence and `![Floor plan](assets/floor.png)`. Both render the Markdown structure. The minimum reader shows the accessible label or source link and loads neither the image component nor the image for preview. The standard reader displays the PNG through its mapped component.
- Replace the standard PNG mapping with a trusted test viewer while the image is visible in an embed, Library and a file detail page. Each receives the original PNG as its sole `File`. Clear the mapping and verify that all three show the fallback. Map PNG back to the shipped image viewer and verify that the image returns without reloading.
- Map a record extension and a second extension to the same viewer. Open the record in Markdown, Library and a Subformat card. The same module receives the current basename and bytes in all three locations. Clearing one entry affects only files with that extension. Record validation, board filters and saving still work.
- Open a binary file in an embed and in the Library. Both viewers must recover the original bytes, including `0x00` and `0xff`, through `file.arrayBuffer()`. Give a PNG an unmapped extension while retaining its `image/png` media type. It must use the reference fallback.
- In the standard reader, exercise an example from every format family above. A CSV with `#H` displays headers, `#L1-L3` displays the requested source lines, and a Mermaid fence and file render the same diagram from the same source. With the diagram mapping cleared, the file becomes a link and the fence becomes literal code.
- While a viewer update is loading, edit the file or select another viewer. When the update finishes, the displayed content and viewer must match the latest file and selection.
- Install a working release, then try an update with a corrupt ZIP or a module that fails to import. The original release must still display the file, including after reopening the workspace offline.
- Disable the selected viewer with a Library filter and unsaved draft active. The affected files return to their source links or labels and the filter and draft survive.
- Export the Markdown and PNG fixture in both compositions and open it offline. With JavaScript disabled, the standard publication retains its static image and the minimum publication retains its labeled reference. Neither publication contacts the Marketplace.
