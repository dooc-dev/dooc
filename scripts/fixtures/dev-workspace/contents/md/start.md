# dooc playground

Write each part of a document with the tools that suit it, then refer to the source where the reader needs it. People and connected assistants can follow the same files from different starting points. In this playground the editor and reader share saved changes.

## How these docs are arranged

- [README.md](README.md) — connect your coding agent to dooc and choose a skill.
- [Concept](contents/md/concept.md) — see how authors and readers work from the same sources.
- [Usage](contents/md/usage.md) — find the steps to write, edit, and publish.
- [Specification](contents/md/reference.md) — look up syntax, configuration, and behavior.
- [Catalog](contents/md/catalog.md) — explore the file viewers and inline examples.
- [UseCases](contents/md/samples.md) — follow an incident or design decision through a sample workspace.
- [AGENTS.md](contents/md/AGENTS.md) — read the repository instructions for coding agents.

## Explore the playground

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
| [Worker capacity](contents/skills/struct/assets/workers/capacity.md) | Change one pool record to control job assignments and a local Terraform plan |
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

- [Concept](contents/md/concept.md) explains how authors and readers work from the same original sources.
- [Usage](contents/md/usage.md) includes the following guides.
  - Create and share your [first document](contents/md/quickstart.md).
  - Choose a workflow for [code and docs](contents/md/code-and-docs.md) and review a semantic diff.
  - Write with [Markdown](contents/md/markdown.md), [blocks](contents/md/blocks.md), [embeds](contents/md/embeds.md), [media](contents/md/media.md), [themes and languages](contents/md/variants.md), [subformats](contents/md/subformats.md), and [linked records](contents/md/records.md).
  - Use the [editor](contents/md/editor.md), [screen guide](contents/md/ux.md), [layout](contents/md/ux-layout.md), [sidebar](contents/md/ux-sidebar.md), [header](contents/md/ux-header.md), [workspaces](contents/md/workspaces.md), [settings](contents/md/manifest-editor.md), [code tools](contents/md/code-tools.md), and [LLM chat](contents/md/llm.md).
  - [Publish](contents/md/publishing.md), [validate](contents/md/ci.md), or connect [plugins](contents/md/plugins.md), [TaskApp](contents/md/taskapp.md), [GitApp](contents/md/gitapp.md), [ChatApp](contents/md/chatapp.md), a [custom plugin](contents/md/plugin-dev.md), and [MCP](contents/md/web-mcp.md).
  - Follow the contributor guides for [development](contents/md/development.md), [performance](contents/md/performance.md), [Rust engine results](contents/md/rust-engine.md), and [releases](contents/md/release.md).
- [Specification](contents/md/reference.md) covers [installation and updates](contents/md/install.md), [configuration](contents/md/manifest.md), [document versions](contents/md/version.md), [commands](contents/md/cli.md), [app runtimes](contents/md/runtimes.md), [architecture](contents/md/system.md), [plugin architecture](contents/md/plugin-architecture.md), [file viewers](contents/md/file-viewer-plugins.md), [diff behavior](contents/md/diff.md), [terms](contents/md/termth.md), and [viewer loading](contents/md/viewer-loading.md).
- [UseCases](contents/md/samples.md) shows how to investigate incidents or review a rollout in a complete sample workspace.

## File viewer examples

| Group | Pages |
| --- | --- |
| Documents and data | [Markdown](contents/md/catalog/markdown.md), [Code](contents/md/catalog/code.md), [Tables](contents/md/catalog/table.md), [Records](contents/md/catalog/record.md), [Calendar](contents/md/catalog/calendar.md), [PDF](contents/md/catalog/pdf.md), [HTML](contents/md/catalog/html.md) |
| Images, sound and motion | [Images](contents/md/catalog/image.md), [Audio](contents/md/catalog/audio.md), [Video](contents/md/catalog/video.md), [Fonts](contents/md/catalog/font.md), [Lottie](contents/md/catalog/lottie.md), [Photoshop](contents/md/catalog/psd.md) |
| Maps and models | [Maps](contents/md/catalog/map.md), [3D models](contents/md/catalog/model.md), [Blender](contents/md/catalog/blend.md), [DXF](contents/md/catalog/dxf.md) |
| Diagrams and text blocks | [Mermaid](contents/md/catalog/mermaid.md), [Graphs](contents/md/catalog/graphth.md), [Schema graphs](contents/md/catalog/schemath.md), [Callouts](contents/md/catalog/callouth.md), [Terms](contents/md/catalog/termth.md) |
| Alternate views | [JSON](contents/md/catalog/json.md), [Lottie in JSON](contents/md/catalog/lottie-json.md), [GeoJSON in JSON](contents/md/catalog/geojson-json.md), [OpenAPI in JSON](contents/md/catalog/openapi-json.md), [YAML](contents/md/catalog/yaml.md), [OpenAPI in YAML](contents/md/catalog/openapi-yaml.md) |
| Inline examples | [Source](contents/md/catalog/code-inline.md), [CSV](contents/md/catalog/csv-inline.md), [TSV](contents/md/catalog/tsv-inline.md), [Records](contents/md/catalog/record-inline.md), [Mermaid](contents/md/catalog/mermaid-inline.md), [Graphs](contents/md/catalog/graphth-inline.md), [Schemas](contents/md/catalog/schemath-inline.md), [Callouts](contents/md/catalog/callouth-inline.md), [Terms](contents/md/catalog/termth-inline.md) |

## A short editing loop

1. Open [the first task](contents/task/first.task), change its priority and due date, and save.
2. Open **Features → Form controls → Tasks** and inspect the changed card. Try another grouping or the list view.
3. Open **Files → History** or **Git** to inspect your changes.
4. Use the sidebar **Version** picker to compare an earlier read-only snapshot with the latest document.

## Development workspace

Restarting `mise run editor` or `mise run reader` recreates that application's playground. Hot reload preserves local edits during the current run. The editor defaults to `http://localhost:2000/` and the reader to `http://localhost:2001/`. Pass `--port 4900` to change the selected application's port.

All records and service identities are illustrative. Local plugin demos need no external account. LLM replies, remote Git workspaces, and external MCP clients use connections you choose. Feature records distinguish shipped behavior from planned or missing capabilities.
