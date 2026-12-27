`dooc.yaml` defines a document and its children, record types, and display settings. Every local path in it is relative to its own folder. A named manifest, `<name>.dooc.yaml`, works the same way. Unknown keys are errors.

The manifest carries no in-band format version declaration. An editor accepts any manifest whose declarations it can interpret correctly, regardless of the format revision the author used. The running version of dooc determines how those declarations behave. The optional top-level `version` configures [document versioning](dooc-docs/contents/md/version.md).

## Document tree

Every manifest has one root `document`. Each child wraps another `document` with the same structure. `children` belongs inside its document; there is no separate `center_contents` section.

```yaml
document:
  title: Handbook
  url: ""
  children:
    - document:
        title: Guide
        url: guide.md
        children:
          - document:
              title: Install
              url: install.md
    - document:
        title: Reference
        url: reference/dooc.yaml
    - document:
        title: Website
        url: https://example.com
```

The root owns `/`. Its file name never adds a URL segment to its children. A document with no `url`, an empty string, or an empty YAML value shows an automatically generated table of contents for all of its descendants. This also works for an empty workspace. Opening `/` does not implicitly redirect to the first page.

In the editor, use the pencil beside the site title to choose a table of contents, Markdown file, or URL. Markdown can start empty. Changing the root keeps the previous file. For a table of contents, choose the target page or manifest and whether to include all descendants.

The same Library view can appear in Markdown. In Library, open **Table of contents**, choose the source and depth, and copy the displayed Markdown. Paths are relative to the owning manifest. A Markdown path selects that page, and a manifest path selects its root. The default includes all descendants in sidebar order. Use `recursive=false` for one level.

```md
![Handbook](dooc.yaml?library=toc)
![Writing content](contents/md/markdown.md?library=toc&recursive=false)
```

![Writing content](dooc-docs/contents/md/markdown.md?library=toc&recursive=false)

Open **Library → Link graph** to see how the document's Markdown pages link to each other. The graph fills the available workspace and starts with every node in view. Scroll the wheel to zoom around the pointer. Hold the middle mouse button and drag to pan. The lower-left controls zoom in, zoom out and fit the entire graph.

An arrow runs from the page containing a link to the page it opens. Links to headings on the same page share one arrow. A red dashed circle marks a referenced file that is missing. In the editor, select a circle to see the full title, file path, incoming links and outgoing links in the editor sidebar. Choose **Open page** there to navigate. In the reader, select an available page to open it or a missing file to see which pages link to it.

Hover over a page or focus its label with the keyboard to highlight its connections. The arrows and neighboring circles stand out while the rest of the graph stays at its usual brightness.

To embed the graph, put one of these examples on its own line. A manifest path shows all its Markdown pages. A page path shows that page and its incoming and outgoing links.

```md
![Page links](dooc.yaml?library=link-graph)
![Pages linked to writing content](contents/md/markdown.md?library=link-graph)
```

| `document.url` | Behavior |
| --- | --- |
| Omitted, `""`, or `null` | Generate a table of contents |
| `contents/md/guide.md?library=toc&recursive=false` | Show the direct children of this page |
| `dooc.yaml?library=link-graph` | Graph the links between the document's Markdown pages |
| `contents/md/guide.md` | Render a local Markdown file |
| `contents/pdf/guide.pdf` | Open a local file with its usual previewer |
| `reference/dooc.yaml` | Include that manifest's root and children |
| `https://github.com/team/docs/blob/main/reference/dooc.yaml` | Include a Git-hosted manifest and its referenced files; GitHub raw URLs work too |
| `https://git.example.com/team/docs.git#main:reference/dooc.yaml` | Include a manifest at an explicit Git branch, tag, or commit |
| `https://example.com` | Show the website inside dooc; HTTP is also accepted |
| `/guide/install` | Navigate directly to a page in this site; queries and heading fragments are allowed |
| `redirect:first` | Redirect to the first immediate child; a child is required |

`url` identifies what to open, not an override for the document's own public path. Local Markdown paths are plain paths, external links have an HTTP(S) scheme, and site links begin with a single `/`. Unsupported schemes, credentials, paths outside the workspace, include cycles, and redirect cycles are errors.

An included manifest keeps its own file. Its relative content paths and Markdown references are resolved from its folder, and its root is mounted at the including document's position. For example, `reference/dooc.yaml` owns `/reference`, and its `install.md` child owns `/reference/install`. A named manifest uses its name instead of the containing folder. Includes cannot also declare inline `children`.

The selected manifest controls workspace settings such as offered languages and themes. Included record types must not conflict with the workspace's existing definitions.

Locally included Markdown pages remain editable. Change their tree structure in the child manifest; the parent sidebar does not move or delete included pages.

Remote Git manifests are read-only in the including workspace. Their Markdown, images, schemas, translations, and nested manifests resolve relative to the remote manifest. The workspace keeps referenced sources under `dooc-imports/`, and source exports include these files. Edit the source repository to change remote content. Public HTTPS sources are supported; embedded credentials, private network addresses, and remote include cycles are rejected. Browser Git access requires a remote that permits browser requests or the Git CORS proxy explicitly configured for that workspace.

Remote branch and tag references are resolved once for a server process or browser worker. Restart the server or reopen the browser workspace to refresh them; use a commit reference for reproducible content. A remote manifest at the repository root uses the repository name as its section URL. Named manifests and manifests in subfolders use the same names as local includes.

Each section uses the version configuration and history of the manifest that provides it, including remote Git sections. See [Document versions](dooc-docs/contents/md/version.md).

### Clicks and link titles

The reader chooses how to open an entry. There is no author-defined `mode` setting.

- A regular click opens the content inside dooc: Markdown as a page, a local file in its previewer, an included document as its section, and a Web URL in an iframe. On desktop and mobile, the iframe fills the central pane without surrounding margins, borders, a URL bar or document controls.
- Web previews use the browser's canvas color for the pane's color scheme. A transparent embedded page must remain readable when it uses the browser's default text colors, including after a light/dark theme change. A website's own background and color-scheme declarations remain in control of its content.
- A middle click or Ctrl/Cmd-click opens a new tab. For Web URLs, that tab opens the original website directly.
- A confirmed framing refusal asks **Open externally?**. **Open externally** opens the website in a new tab; **Cancel** keeps the preview and its external-opening action. The workspace server also checks public HTTPS response headers for explicit framing denials. Loading, timeouts and network errors do not show the external-opening action. Browsers can hide cross-origin framing failures, and header checks cannot resolve every policy or redirect; middle-click or Ctrl/Cmd-click the sidebar entry to open the original website in that case.

Sidebar rows and generated contents cards identify links through the title: entries that open an included document, an HTTP(S) website, another site page, or `redirect:first` use an underlined title in the link color. Ordinary Markdown, local files and generated contents keep their normal title styling. There are no destination badges, auxiliary icons, or type/extension labels. Existing page artwork remains unchanged. A Git-hosted `dooc.yaml` opens as an included document, not a Web preview.

Static HTML exports remain offline: Web pages ask before opening the website externally. Network-enabled HTML exports can show Web pages in iframes.

Iframe regression checks use a real local HTTP page with a transparent background. They verify text contrast in light and dark themes, live theme changes, reader/editor navigation, and desktop/mobile layouts; loading the document alone does not prove that its text is visible.

The [Version specification](dooc-docs/contents/md/version.md) describes the `version` setting, automatic numbering, and reader publication selectors.

### Planned manifest authorization

**Status: Planned; not implemented.** Server-hosted dooc will support additional authorization when `document.url` resolves to another `dooc.yaml` or `<name>.dooc.yaml`. This includes local child manifests and supported remote manifest sources. Access to the selected root manifest remains subject to the host's existing access policy; opening the root does not automatically authorize a protected child.

This feature applies only to manifest connections. Ordinary Web URLs, iframe previews, local file previews and Markdown links do not acquire a new authentication option. Web destinations retain their own login flow and sessions. A manifest connection uses data requests controlled by dooc, so the server can handle credentials, authorization challenges and retries explicitly. An iframe or normal browser navigation cannot accept arbitrary authorization headers from the parent page; cross-origin communication requires cooperation from the destination. See [same-origin restrictions](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy).

The server owns the policy for each resolved target manifest and the integration with its authentication provider. Document files do not supply executable authentication handlers, secrets or arbitrary credential destinations. This decision introduces no new YAML keys or public authentication API; the provider and host configuration remain to be designed.

The intended flow is:

1. Before authorization, show the parent-authored entry title and a locked state. Do not expose the child's contents or descendants through the parent page.
2. On entry, the server checks the user's root access and target policy. It returns **allow**, **challenge** or **deny**. A challenge requests the additional authentication needed; deny means the user lacks access.
3. After successful authentication, the server checks authorization again and opens the requested child page. An existing valid grant can be reused for that session and target until it expires or is revoked.

Permission to read a document and the strength or freshness of a user's authentication are separate checks. Reauthentication or MFA can satisfy a challenge without granting a missing permission. [RFC 9470](https://www.rfc-editor.org/rfc/rfc9470.html) describes step-up authentication challenges.

For a child on the same server, the grant can stay in the server session. A remote source requires credentials accepted by that destination, limited to that destination and the required access. Never forward the root session cookie or bearer token to an arbitrary manifest URL or redirect. The current remote importer supports public Git sources only; authenticated remote retrieval still needs implementation.

The target manifest defines an access boundary for its contents, including nested documents and their assets. The server must enforce it on direct URLs, search, previews, file and record operations, attachments, version history, MCP and export requests. Alternate links to the same protected source must not bypass the policy, and nested includes must retain their parent restrictions. Shared caches and change notifications must not disclose protected content or reuse another user's authorization. The existing eager manifest expansion must respect this boundary before returning data to a client.

Browser-only workspaces and standalone HTML or ZIP files cannot enforce this server policy. Exporting protected content requires an explicit server-side policy because the resulting artifact cannot preserve the runtime access boundary. A source that is publicly accessible at its original URL also remains publicly accessible outside dooc.

Implementation is tracked as **Manifest step-up authorization** in **Specification → Feature gaps**.

## Keys

| Key                           | Value                                                      |
| ----------------------------- | ---------------------------------------------------------- |
| `system.accent_color`         | Optional six-digit hex accent, for example `"#276A85"`. Choose it in Settings or type it directly. |
| `system.default_lang`         | Language tag of the source pages; `en` when omitted        |
| `system.languages`            | Offered languages; must include the default                |
| `system.themes`               | Offered themes: `light`, `dark`                            |
| `system.licence`              | Local licence file, included in source exports             |
| `system.gitignore`            | Optional [ignore file](#ignore-file) for this workspace    |
| `system.skills`               | Project-authored `SKILL.md` paths published over [MCP](dooc-docs/contents/md/web-mcp.md#project-skills) |
| `system.library`              | Reference views including `urls`, `url-previews`, `skills`, `toc`, and `link-graph` |
| `system.format`               | Per-extension `viewer`, `inline_viewers`, `codeblock`, `folders`, and `files` |
| `system.files.default_layout` | Use extension-based folders for legacy operations that generate a file without an explicit path. |
| `system.files.upload_directory` | Default destination for new files in the editor. Use a relative folder path or `.` for the project root. |
| `document`                    | Required root document                                    |
| `document.sidebar.title`      | Site title per language; must include the default language |
| `document.icon`               | Local SVG path, or `light` and `dark` SVG paths for the root |
| `json_subformats`             | Record types                                               |
| `default_subformat_folder`    | Folder scanned for records and used by **Create**          |

## Ignore file

By default, dooc follows Git's ignore rules and keeps tracked files visible. Outside a repository it reads `.gitignore` files in the project tree.

To choose a separate set of rules for dooc, enter a path under **Settings → system → gitignore** or edit the selected manifest.

```yaml
system:
  gitignore: .doocignore
```

Create `.doocignore` beside the manifest. For example, these rules hide drafts and log files while keeping a sample log visible.

```gitignore
/drafts/
*.log
!example.log
```

The path and patterns are relative to the selected manifest's directory, even if the rules file lives in a subfolder. Use a regular UTF-8 file inside the project. Source ZIPs include this file. A missing or unreadable file produces an error.

With this setting, dooc uses only the selected rules for the entire workspace, including documents it imports. They can hide tracked files and expose files that Git ignores. Check the rules before publishing. Git itself is unchanged. Clear the field to restore automatic ignore handling.

You can keep code projects under `files/`. Automatic file discovery skips `node_modules` and `__pycache__` at every depth, including when you select an ignore file. Source files such as `files/app/src/index.ts` stay available for embeds and Format collections. Add `dist/` or `build/` to your rules to exclude generated output in nested projects.

## Page tree entries

| Entry        | Keys                                                |
| ------------ | --------------------------------------------------- |
| Page         | `url`, `title`, `icon`, `children`                 |
| Record board | `subformat` (an `ext`), `title`, `icon`, `children` |
| Library page | `library` (`urls`, `url-previews`, `skills`, `toc`, or `link-graph`), `title`, `icon`, `children` |
| Format page | `format` (an extension or semantic trait path), `title`, `icon`, `children` |

Every entry above is the value of a `document` key, including boards and Library pages. `url`, `subformat`, `library`, and `format` are alternative content sources. `title` is the page name in navigation and editor tabs; a Markdown page without one uses its file name. Reader and published HTML tabs keep the root document title across page navigation. It is not added to the page body: write headings in the content itself. `icon` is a local SVG file shown beside the entry in the tree. It is drawn as an image, so give it fixed colours that read on both themes; `currentColor` does not follow the theme. A board without an `icon` uses the icon of its record type. In the editor, choose an icon in the sidebar to open the picker: **Standard icons** offers a selection from [Lucide](https://lucide.dev), and **Project SVG files** lists SVGs already in the workspace. Choosing a standard icon copies its SVG into the workspace and references that path, so you can edit the file afterward. The root's `sidebar` holds its localized title, which defaults to the root document title.

### Document icon

The root `document.icon` is the single source for the sidebar header and the reader's [browser tab icon](dooc-docs/contents/md/publishing.md#browser-tab-identity). Use one SVG path for a shared icon, or a map for explicit theme variants:

```yaml
document:
  title: Handbook
  icon:
    light: contents/svg/logo.svg
    dark: themes/dark/contents/svg/logo.svg
```

The sidebar icon follows the visible pane in the editor and the document theme in readers and published HTML. Switching between light and dark panes also switches the icon. The dooc logo uses a dark stroke in light mode and a white stroke in dark mode. For other icons, dooc loads the declared theme path and preserves the original colors. Auto follows the system appearance. The browser tab follows the browser's light or dark appearance. Child page icons remain local SVG paths and do not replace the root icon. File moves, source exports, icon uploads, and HTML builds use the same root setting.

Older `document.sidebar.icon` values remain readable for migration. Settings, YAML saves, icon uploads, and manifest serialization move that value to `document.icon`, preserving both theme paths. Defining both fields is an error; remove the old field instead of relying on an implicit priority. Legacy `left_sidebar` and flat manifests retain their existing formats.

A `library: link-graph` page shows links between the owning manifest’s Markdown pages. A `library: toc` page shows the owning manifest’s hierarchy. Skills lists the selected manifest's `system.skills` entries, with a dedicated icon, searchable names and descriptions, expandable instructions, and source links. Use `library: skills` for a document page. Format collects content by extension, including local files and inline code blocks. A page uses `library: urls` or `format: svg`; formats discovered in content and registered subformats appear in the Format picker. Semantic traits such as `media`, `images`, and `codes` can also be selected or used in a page, for example `format: media/images`. See [Semantic Format collections](dooc-docs/contents/md/manifest-editor.md#semantic-format-collections).

Open **dooc.yaml** at the top of the workspace tools card to edit settings. Under `system.format`, add an extension without a leading dot. `folders` collects matching files recursively and `files` adds exact paths. Both are relative to the owning manifest, respect workspace boundaries and Git ignore rules, and are retained in source exports. `codeblock` defaults to `true`; set it to `false` to collect files without inline fences of that format. It does not change document rendering or reference extraction. Known fence aliases share their extension: `typescript` and `ts` belong to `ts`.

Set `viewer` for the ordinary file preview and list `inline_viewers` in priority order. Each entry takes a `name`, an optional local `svg` path and a component `path`. dooc opens the first matching inline view automatically. If none matches, it uses `viewer` or the standard preview for the extension. A project can select a shipped component, a local JavaScript module or a public GitHub module. Review local and GitHub code in **Plugins → File viewers** before it runs. See [Project viewers](dooc-docs/contents/md/file-viewer-plugins.md#project-viewers).

By default, images, PDF, video, tables, diagrams and code use their existing previews. Other files retain a file link. Registered subformats retain their schema and record views. Existing `system.library.files` and content-format `library` pages remain readable and migrate on save without changing page routes. Conflicting old and new definitions are rejected. See [Manifest editor](dooc-docs/contents/md/manifest-editor.md).

## Page URLs

URLs follow the `document.children` hierarchy. Each Markdown page uses its file name without `.md`: `contents/md/start.md` directly under the root is `/start`, and the same page under `contents/md/guide.md` is `/guide/start`. Source folders and the `_docs` prefix are not part of the URL. Changing a Markdown page's display title does not change its URL. Generated pages and links use their title as the URL segment, or `page-N` when untitled. URL segments are percent-encoded.

Library pages use their `library` value, Format pages their `format` value, and record boards their `subformat` value. For example, `format: termth` under `reference.md` is `/reference/termth`.

Other local files keep their full file name as the URL segment: `contents/pdf/guide.pdf` directly under the root is `/guide.pdf`.

Sibling pages must have distinct URL names. Top-level names starting with `_`, plus `api` and `assets`, are reserved for application routes. Language and version remain query parameters, such as `/start?lang=eng&version=1.0.0`. In a CLI session, document paths start at the host root, including `/client`, `/server` and `/mcp` when documents use those names.

## Record type entries

| Key                  | Value                           |
| -------------------- | ------------------------------- |
| `ext`                | File extension without the dot  |
| `format`             | `yaml`, `json`, or `toml`       |
| `schema`             | Local JSON Schema path          |
| `icon`               | Local SVG file for the type     |
| `layouts.card_title` | Field shown as the card heading |
| `layouts.group_by`   | Enum field used for columns     |
| `layouts.sort_by`    | Field used for ordering         |
| `layouts.sort_order` | `asc` or `desc`                 |

## This workspace

Resource indexing accepts explicit references to the active manifest and public files under `.dooc/fonts`, including `.dooc/fonts/LICENSE.txt`, even though these settings are outside the Files browser's managed-file list. Workspace-boundary, symlink-target, Git-ignore and regular-file checks still apply; other hidden files and unavailable references remain errors. The Files browser's editable-file scope stays unchanged.

![](dooc.yaml)

The editor rewrites this file when pages are added, moved, or renamed, so hand edits and tree edits are interchangeable.

Older `center_contents` lists and `file` entries remain readable. To migrate, move the list to `document.children`, wrap each entry in `document`, replace `file` with `url`, and move `left_sidebar` to `document.sidebar`. Choose the root's content explicitly, or leave its `url` empty for a table of contents. Moving an existing `index.md` page to the root changes its old `/index` URL and any `/index/...` descendants; update links to those public paths as part of that migration.

## Files beside it

| Path                             | Purpose                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `themes/<theme>/…`               | [Theme variants](dooc-docs/contents/md/variants.md)                                    |
| `locales/<lang>/…`               | [Translations](dooc-docs/contents/md/variants.md)                                      |
| `.dooc/fonts/`                   | Project fonts, managed with `dooc font`                                      |
| `.dooc/plugins/`                 | Installed [plugin](dooc-docs/contents/md/plugins.md) ZIPs                              |
| `.dooc/snapshots/`               | [History](dooc-docs/contents/md/workspaces.md#history) when the workspace is not under Git |
| `.dooc/code-languages/`          | Extra TextMate grammars for code highlighting                                |
| `.dooc/editor-tools/<lang>.json` | Formatter and linter commands for code fences                                |
| `docs.config.mjs`                | Language adapters for term matching and prose linting                        |

When `dooc editor run` or `dooc reader run` opens a repository with `--repo`, these files are retained, but `docs.config.mjs` is not loaded, external editor-tool commands do not run, and workspace plugin ZIPs cannot be activated. Built-in JSON tools and syntax highlighting remain available. Open a trusted local checkout without `--repo` to use its executable configuration; an explicitly selected local `--reader-plugins` module also works in a remote session. See [Git repositories](dooc-docs/contents/md/cli.md#git-repositories) and [Code tools](dooc-docs/contents/md/code-tools.md).

Opening a local folder runs its `docs.config.mjs`. Before you trust a project you downloaded, open it with `--repo`.

dooc never writes `docs.config.mjs`, `.dooc/editor-tools/` or `.dooc/plugins/` from a document tool, the text file editor or MCP. Edit them outside dooc. Install plugins from the Plugins tool. Files under `.git` cannot be read, embedded or saved.

A branch opened from the branch selector uses the language adapters and editor tools of the folder you started with. To use the branch's own code, open that branch in a separate dooc process.

Folder names such as `contents/md/` are a convention. Only the paths written in `dooc.yaml`, links, and embeds matter.

An editor tool configuration, for example `.dooc/editor-tools/typescript.json`:

```json
{
  "formatter": ["pnpm", "exec", "prettier", "--stdin-filepath", "example.ts"],
  "linter": ["node", ".dooc/editor-tools/check-typescript.mjs"]
}
```
