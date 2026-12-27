`![caption](path)` on its own line embeds a file. The path is relative to `dooc.yaml`. An embed stores the path, not a copy: edit the file and every page that embeds it follows.

## Previewers

Open the [Catalog](dooc-docs/contents/md/catalog.md) for the full list of formats and interactive examples. The file extension selects the previewer. The standard distribution supplies the previews below as mapped Web Components. The minimum reader displays Markdown and source links. [File viewers](dooc-docs/contents/md/file-viewer-plugins.md)

| Previewer | Extensions                                                                                                                                                                                                               | Example                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Table     | `csv`, `tsv`                                                                                                                                                                                                             | [Tables](dooc-docs/contents/md/embeds.md#tables)           |
| Code      | `txt`, `text`, `diff`, `patch`, `graphql`, `tf`, `log`, `json`, `yaml`, `yml`, `toml`, `xml`, `css`, `js`, `jsx`, `ts`, `tsx`, `mjs`, `cjs`, `py`, `rs`, `go`, `java`, `c`, `h`, `cpp`, `hpp`, `cs`, `rb`, `php`, `swift`, `kt`, `sh`, `bash`, `ps1`, `sql`, `tdl` | [Source code](dooc-docs/contents/md/embeds.md#source-code) |
| Markdown  | `md`, `markdown`                                                                                                                                                                                                         | [Blocks](dooc-docs/contents/md/blocks.md)                  |
| Image     | `svg`, `png`, `jpg`, `jpeg`, `webp`, `gif`                                                                                                                                                                               | [Media](dooc-docs/contents/md/media.md)                    |
| Video     | `mp4`, `webm`                                                                                                                                                                                                            | [Media](dooc-docs/contents/md/media.md)                    |
| Audio | `mp3`, `wav`, `flac`, `ogg`, `oga`, `m4a`, `aac` | [Waveform and loop](dooc-docs/contents/md/catalog/audio.md) |
| Font | `ttf`, `otf`, `woff`, `woff2` | [Specimen](dooc-docs/contents/md/catalog/font.md) |
| Lottie | `lottie` and matching JSON | [Animation](dooc-docs/contents/md/catalog/lottie.md) |
| Map | `geojson`, `gpx`, `kml`, `kmz` and matching JSON | [Offline maps](dooc-docs/contents/md/catalog/map.md) |
| Calendar | `ics` | [Schedule](dooc-docs/contents/md/catalog/calendar.md) |
| Photoshop | `psd`, `psb` | [Composite and layers](dooc-docs/contents/md/catalog/psd.md) |
| 3D model | `blend`, `glb`, `gltf`, `obj` and [other model formats](dooc-docs/contents/md/catalog.md) | [3D model](dooc-docs/contents/md/catalog/model.md) |
| HTML      | `html`, `htm`                                                                                                                                                                                                            | [Media](dooc-docs/contents/md/media.md)                    |
| PDF       | `pdf`                                                                                                                                                                                                                    | [Media](dooc-docs/contents/md/media.md)                    |
| DXF       | `dxf`                                                                                                                                                                                                                    | [Media](dooc-docs/contents/md/media.md)                    |

Block files (`.callouth`, `.graphth`, `.schemath`, `.termth`, `.mermaid`) and record files (`.issue` and other registered extensions) are covered in [Blocks](dooc-docs/contents/md/blocks.md) and [Linked records](dooc-docs/contents/md/records.md).

## Fragments

| Fragment   | Applies to    | Effect                                 |
| ---------- | ------------- | -------------------------------------- |
| `#L10`     | any text file | Show one line as source                |
| `#L10-L20` | any text file | Show an inclusive line range as source |
| `#H`       | `csv`, `tsv`  | Use the first row as column headings   |

Without `#H`, columns are numbered and every row is data. A line fragment always shows source, so `![](file.csv#L1-L3)` shows raw CSV lines instead of a table.

## Tables

`![Release readiness](contents/csv/release.csv)`

![Release readiness](dooc-docs/contents/csv/release.csv)

`![Preview inventory](contents/tsv/inventory.tsv#H)`

![Preview inventory](dooc-docs/contents/tsv/inventory.tsv#H)

`![](contents/csv/release.csv#L1-L2)`

![](dooc-docs/contents/csv/release.csv#L1-L2)

## Source code

A whole file:

![](dooc-docs/contents/ts/preview.ts)

Lines 2 to 5 of a file, `![](contents/js/filter.js#L2-L5)`:

![](dooc-docs/contents/js/filter.js#L2-L5)

![](dooc-docs/contents/py/report.py)

![](dooc-docs/contents/sh/check.sh)

## Structured data

JSON, YAML, TOML, and XML use the code previewer.

![](dooc-docs/contents/json/workspace.json)

![](dooc-docs/contents/yaml/project.yaml)

![](dooc-docs/contents/toml/settings.toml)

![](dooc-docs/contents/xml/feed.xml)

## OpenAPI

OpenAPI 3 and Swagger 2 descriptions in JSON or YAML blocks and linked files open in Scalar API Reference automatically. Select **JSON** or **YAML** above the reference to return to the source. Copy and download use the original text in either view. Internal schema references work offline. Bundle external schemas into the description to include them.

Use the corner arrows on any code block to expand the source or its open API reference. Adjust the zoom with **+** and **−**, or select the percentage to reset it. Press Escape or select the close icon to return to the document.

![Notes API description](dooc-docs/contents/yaml/notes-api.yaml)

## URLs

| Source                             | Result                                     |
| ---------------------------------- | ------------------------------------------ |
| `https://` URL on a viewer's domain | [File viewer](dooc-docs/contents/md/file-viewer-plugins.md#url-domains) |
| `https://` URL matched by a plugin | [Plugin card](dooc-docs/contents/md/plugins.md)      |
| `https://` URL of a text file      | Remote source embed, fetched by the reader |
| Any other URL                      | Stays a link                               |

Use a public HTTPS file URL, such as a Git host's raw file URL. Git repository references such as `https://host/repo.git#ref:path` are not supported as embeds. To open a whole Git workspace, use [the CLI's `--repo` option](dooc-docs/contents/md/cli.md#git-repositories).

URLs with credentials are rejected. `dooc reader embed` keeps URL references by default, so the page fetches them when it is opened. `--url-preview embed` stores the fetched content in the file instead; static HTML selects embed mode automatically. See [Build output](dooc-docs/contents/md/cli.md#build-output) for mode constraints and snapshot limits.
