# dooc playground

Choose a page and try a feature. The editor and reader share these sample files, so saved edits appear in both views.

- [Documents](contents/md/index.md) — the complete guides for writing, editing, and publishing.
- [Features](contents/md/features.md) — demonstrations and the full list of shipped, planned, and missing features.
- [Project delivery](contents/md/atlas.md) — a fictional project with linked JSON, YAML, and TOML records.
- [Formats](contents/md/collections.md) — images, video, code, diagrams, tables, and document collections.
- [Library](contents/md/library.md) — URL references, link previews, project skills, and local integrations.

## Choose something to try

| Page | Try |
| --- | --- |
| [Features](contents/md/features.md#feature-status) | Search every feature record, filter by status, and read the remaining gaps |
| [Editing playground](contents/md/playground.md) | Edit and save Markdown, follow links, fold headings, validate, and undo |
| [Diagrams and blocks](contents/md/blocks.md) | Mermaid, graphth, schemath, callouts, terms, CSV, and TSV |
| [File embeds](contents/md/embeds.md) | Edit shared sources, inspect line ranges, sort and resize tables |
| [Media gallery](contents/md/media.md) | Expand images, video, HTML, PDF, and CAD; zoom, pan, download, and play |
| [Editable architecture drawing](contents/svg/hosting.drawio.svg) | Inspect an SVG that retains its draw.io source |
| [Form controls](contents/md/form-controls.md) | Dates, enums, numbers, booleans, arrays, nested objects, validation, and schema editing |
| [Embedded records](contents/md/form-controls.md#embedded-records) | Switch cards, lists, and tables; filter records and choose displayed fields |
| [Formats](contents/md/collections.md) | Resize grids, switch Grid/List/Table, filter folders, sort, paginate, expand, and download |
| [Themes and languages](contents/md/variants.md) | Compare Light and Dark; switch this home page between English, Japanese, and Chinese |
| [Custom highlighting](contents/md/playground.md#custom-highlighting) | Choose a bundled font and inspect the taskplan grammar |
| [Formatting and diagnostics](contents/md/playground.md#format-and-validate) | Format JSON with Shift+Alt+F and inspect warnings and errors |
| [Library](contents/md/library.md) | Preview links with the mouse or keyboard, find source locations, and inspect the sample skill |
| [Local integrations](contents/md/integrations.md) | Edit a ticket, review a pull request, reply, react, and try demo sign-in |
| [History playground](contents/md/history.md) | Compare main and example, inspect changes, and browse document versions |
| [Editor guide](contents/md/editor.md) | Search pages and files; upload, rename, move, and inspect references |
| [Manifest editor](contents/md/manifest-editor.md) | Add and reorder pages, configure formats and libraries, and compare settings with YAML |
| [Workspaces](contents/md/workspaces.md) | Open another pane, create a branch, or connect another client |
| [LLM chat](contents/md/llm.md) | Attach selected text, files, or `$review-playground`; inspect context before sending |
| [MCP and export](contents/md/integrations.md#mcp-and-export) | Connect a chosen assistant, export sources, or build a reader |

For an embedded website, open **Features → Iframe test page** while the development server runs. Compare light and dark themes, then use **Features → dooc.dev** to try an external website.

## Project pages

| Page | Try |
| --- | --- |
| [Project overview](contents/md/atlas.md) | Follow teams, projects, and source records through a fictional launch |
| [Roadmap and milestones](contents/md/roadmap.md) | Compare dates, priorities, progress, and linked milestones |
| [Work and acceptance](contents/md/workflow.md) | Inspect issues, status changes, and acceptance criteria |
| [Decisions and reviews](contents/md/decisions.md) | Follow decision notes and their linked work |
| [Record model](contents/md/atlas-records.md) | Explore schema relationships across JSON, YAML, and TOML |

## Guides and reference

- **Getting started:** [First document](contents/md/quickstart.md), [installation](contents/md/install.md), and [sample workspaces](contents/md/samples.md).
- **Writing:** [Markdown](contents/md/markdown.md), [blocks](contents/md/blocks.md), [embeds](contents/md/embeds.md), [media](contents/md/media.md), [themes and languages](contents/md/variants.md), [subformats](contents/md/subformats.md), and [linked records](contents/md/records.md).
- **Editor controls:** [Editor guide](contents/md/editor.md), [screen guide](contents/md/ux.md), [layout](contents/md/ux-layout.md), [sidebar](contents/md/ux-sidebar.md), [header](contents/md/ux-header.md), [workspaces](contents/md/workspaces.md), [settings](contents/md/manifest-editor.md), [code tools](contents/md/code-tools.md), and [LLM chat](contents/md/llm.md).
- **Integrations:** [Plugins](contents/md/plugins.md), [TaskApp](contents/md/taskapp.md), [GitApp](contents/md/gitapp.md), [ChatApp](contents/md/chatapp.md), [plugin development](contents/md/plugin-dev.md), [plugin architecture](contents/md/plugin-architecture.md), and [MCP](contents/md/web-mcp.md).
- **Publishing:** [Build and share](contents/md/publishing.md), [validation](contents/md/ci.md), [commands](contents/md/cli.md), and [app runtimes](contents/md/runtimes.md).
- **Reference:** [Overview](contents/md/reference.md), [configuration](contents/md/manifest.md), [document versions](contents/md/version.md), [development](contents/md/development.md), [architecture](contents/md/system.md), [diff behavior](contents/md/diff.md), [viewer loading](contents/md/viewer-loading.md), and [releases](contents/md/release.md).

## A short editing loop

1. Open [the first task](contents/task/first.task), change its priority and due date, and save.
2. Open **Features → Form controls → Tasks** and inspect the changed card. Try another grouping or the list view.
3. Open **Files → History** or **Git** to inspect your changes.
4. Use the sidebar **Version** picker to compare an earlier read-only snapshot with the latest document.

## Development workspace

Restarting `mise run dev` recreates this disposable workspace. Hot reload preserves local edits during the current run. Use the URLs printed by the task; defaults are editor `http://localhost:2000/client/` and reader `http://localhost:2001/client/`. With `--port 4900`, they use 4900 and 4901.

All records and service identities are illustrative. Local plugin demos need no external account. LLM replies, remote Git workspaces, and external MCP clients use connections you choose. Feature records distinguish shipped behavior from planned or missing capabilities.
