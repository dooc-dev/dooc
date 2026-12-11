Use this section to look up what a document accepts and how dooc interprets it. The tables below cover syntax. For setup and execution, see [Install & update](dooc-docs/contents/md/install.md), [dooc.yaml](dooc-docs/contents/md/manifest.md), [Commands](dooc-docs/contents/md/cli.md), and [Application hosting](dooc-docs/contents/md/runtimes.md).

For implementation behavior, see [Architecture](dooc-docs/contents/md/system.md), [Plugin architecture](dooc-docs/contents/md/plugin-architecture.md), [Diff design](dooc-docs/contents/md/diff.md), and [Viewer loading](dooc-docs/contents/md/viewer-loading.md). The **Feature gaps** board records the status of individual features.

## Writing

| Feature            | Syntax                                              | Page                                    |
| ------------------ | --------------------------------------------------- | --------------------------------------- |
| Page title         | `title` on the page entry in `dooc.yaml`            | [dooc.yaml](dooc-docs/contents/md/manifest.md)    |
| Text               | headings, lists, tables, quotes, `**bold**`, `*em*` | [Markdown](dooc-docs/contents/md/markdown.md)     |
| Page link          | `[text](contents/md/page.md#heading)`               | [Markdown](dooc-docs/contents/md/markdown.md)     |
| Figure link        | `[text](contents/svg/file.svg)`                     | [Markdown](dooc-docs/contents/md/markdown.md)     |
| Term link          | `[text](contents/termth/file.termth)`               | [Markdown](dooc-docs/contents/md/markdown.md)     |
| Code fence         | ` ```typescript `                                   | [Markdown](dooc-docs/contents/md/markdown.md)     |
| Callout            | ` ```callouth <caption> `                           | [Blocks](dooc-docs/contents/md/blocks.md)         |
| Relationship graph | ` ```graphth <caption> `                            | [Blocks](dooc-docs/contents/md/blocks.md)         |
| ER diagram         | ` ```schemath <caption> `                           | [Blocks](dooc-docs/contents/md/blocks.md)         |
| Term definition    | ` ```termth `                                       | [Blocks](dooc-docs/contents/md/blocks.md)         |
| Mermaid            | ` ```mermaid `                                      | [Blocks](dooc-docs/contents/md/blocks.md)         |
| Inline table       | ` ```csv <caption> `, ` ```tsv <caption> `          | [Blocks](dooc-docs/contents/md/blocks.md)         |
| Inline record      | ` ```.feature `                                       | [Subformats](dooc-docs/contents/md/subformats.md) |

## Embedding

| Feature       | Syntax                                                             | Page                                     |
| ------------- | ------------------------------------------------------------------ | ---------------------------------------- |
| Embed a file  | `![caption](path/from/dooc.yaml)`                                  | [File embeds](dooc-docs/contents/md/embeds.md)     |
| Line range    | `![](file.js#L2-L5)`                                               | [File embeds](dooc-docs/contents/md/embeds.md)     |
| Table         | `.csv`, `.tsv`; `#H` treats row one as header                      | [File embeds](dooc-docs/contents/md/embeds.md)     |
| Source code   | `.ts`, `.py`, `.json`, `.yaml`, `.txt`, …                          | [File embeds](dooc-docs/contents/md/embeds.md)     |
| Block files   | `.md`, `.callouth`, `.graphth`, `.schemath`, `.termth`, `.mermaid` | [Blocks](dooc-docs/contents/md/blocks.md)          |
| Image         | `.svg`, `.png`, `.jpg`, `.webp`, `.gif`                            | [Media](dooc-docs/contents/md/media.md)            |
| Video         | `.mp4`, `.webm`                                                    | [Media](dooc-docs/contents/md/media.md)            |
| HTML fragment | `.html`                                                            | [Media](dooc-docs/contents/md/media.md)            |
| PDF           | `.pdf`                                                             | [Media](dooc-docs/contents/md/media.md)            |
| DXF drawing   | `.dxf`                                                             | [Media](dooc-docs/contents/md/media.md)            |
| Record card   | `![](contents/feature/file.feature)`                                   | [Linked records](dooc-docs/contents/md/records.md) |
| Plugin card   | `![](https://service/item)` with a plugin                          | [Plugins](dooc-docs/contents/md/plugins.md)        |
| File viewer   | Markdown-only minimum reader and extension-based Web Components | [File viewers](dooc-docs/contents/md/file-viewer-plugins.md) |

## Variants

| Feature       | Where                                | Page                                 |
| ------------- | ------------------------------------ | ------------------------------------ |
| Theme variant | `themes/<theme>/<same path>`         | [Variants](dooc-docs/contents/md/variants.md)  |
| Translation   | `locales/<ISO 639-3>/<same path>.md` | [Variants](dooc-docs/contents/md/variants.md)  |
| Site icon     | `document.icon.light` / `.dark`  | [dooc.yaml](dooc-docs/contents/md/manifest.md#document-icon) |
| Page icon     | `icon` on a `document` entry  | [dooc.yaml](dooc-docs/contents/md/manifest.md) |

## Records

| Feature                     | Where                                                        | Page                                     |
| --------------------------- | ------------------------------------------------------------ | ---------------------------------------- |
| Record type                 | `json_subformats` entry: `ext`, `format`, `schema`, `icon`   | [Subformats](dooc-docs/contents/md/subformats.md)  |
| Board defaults              | `layouts`: `card_title`, `group_by`, `sort_by`, `sort_order` | [Subformats](dooc-docs/contents/md/subformats.md)  |
| Board page                  | `document` entry: `subformat`, `title`                | [Subformats](dooc-docs/contents/md/subformats.md)  |
| Columns                     | top-level `enum` property                                    | [Subformats](dooc-docs/contents/md/subformats.md)  |
| Date sorting                | `format: date` or `date-time`                                | [Subformats](dooc-docs/contents/md/subformats.md)  |
| Create template             | first entry of schema `examples`                             | [Subformats](dooc-docs/contents/md/subformats.md)  |
| Cross-schema `$ref`         | `other.schema.json#/$defs/ref`                               | [Linked records](dooc-docs/contents/md/records.md) |
| Shared definitions file     | a schema with only `$defs`                                   | [Linked records](dooc-docs/contents/md/records.md)   |
| Enum behind `$ref`          | still usable for columns                                     | [Linked records](dooc-docs/contents/md/records.md)   |
| One of several record types | `anyOf` of two `$ref`                                        | [Linked records](dooc-docs/contents/md/records.md)   |
| Pipeline input              | `json_subformats` read by a script                           | [CI/CD](dooc-docs/contents/md/ci.md)               |

## Project and tools

| Feature           | Where                                                | Page                                 |
| ----------------- | ---------------------------------------------------- | ------------------------------------ |
| Page tree         | `document.children`                                    | [dooc.yaml](dooc-docs/contents/md/manifest.md) |
| Languages, themes | `system`                                             | [dooc.yaml](dooc-docs/contents/md/manifest.md) |
| Project folder    | `.dooc/fonts`, `.dooc/plugins`, `.dooc/editor-tools` | [dooc.yaml](dooc-docs/contents/md/manifest.md) |
| Edit and view     | `dooc editor run`, `dooc reader run`                             | [Commands](dooc-docs/contents/md/cli.md)       |
| Edit together     | `dooc editor run --shared <branch>`                        | [Editor](dooc-docs/contents/md/editor.md)      |
| Validate          | `dooc check`                                         | [Commands](dooc-docs/contents/md/cli.md)       |
| Share             | `dooc reader embed`, `dooc reader embed --format zip`                             | [Commands](dooc-docs/contents/md/cli.md)       |
| Agents            | `dooc editor run --only mcp`                   | [Commands](dooc-docs/contents/md/cli.md)       |
