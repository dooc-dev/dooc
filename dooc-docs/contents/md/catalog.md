Choose a viewer to open a working example. The tables show the default file assignments in the standard editor and reader. To try a file in your own page, put `![Caption](path/to/file)` on its own line, with the path relative to `dooc.yaml`.

## Inline views

Use the buttons above an inline preview to switch between views. Select **JSON** or **YAML** to read the source. Try [JSON](dooc-docs/contents/md/catalog/json.md) as a [Lottie animation](dooc-docs/contents/md/catalog/lottie-json.md), a [map](dooc-docs/contents/md/catalog/geojson-json.md) or an [OpenAPI reference](dooc-docs/contents/md/catalog/openapi-json.md). The same reference view also accepts [OpenAPI in YAML](dooc-docs/contents/md/catalog/openapi-yaml.md).

Choose a fence to see its rendered result. In the editor, expand the source alongside the preview.

| Inline format | Examples |
| --- | --- |
| Text and code | [Source](dooc-docs/contents/md/catalog/code-inline.md), [Callout](dooc-docs/contents/md/catalog/callouth-inline.md), [Term](dooc-docs/contents/md/catalog/termth-inline.md) |
| Tables and records | [CSV](dooc-docs/contents/md/catalog/csv-inline.md), [TSV](dooc-docs/contents/md/catalog/tsv-inline.md), [Subformat record](dooc-docs/contents/md/catalog/record-inline.md) |
| Diagrams | [Mermaid](dooc-docs/contents/md/catalog/mermaid-inline.md), [Graph](dooc-docs/contents/md/catalog/graphth-inline.md), [Schema graph](dooc-docs/contents/md/catalog/schemath-inline.md) |

## Documents and data

| Viewer | Extensions | Try it |
| --- | --- | --- |
| [Markdown](dooc-docs/contents/md/catalog/markdown.md) | `.md` `.markdown` | Embed a reusable passage. |
| [Code](dooc-docs/contents/md/catalog/code.md) | `.txt` `.text` `.diff` `.patch` `.graphql` `.tf` `.log` `.json` `.yaml` `.yml` `.toml` `.xml` `.css` `.js` `.jsx` `.ts` `.tsx` `.mjs` `.cjs` `.py` `.rs` `.go` `.java` `.c` `.h` `.cpp` `.hpp` `.cs` `.rb` `.php` `.swift` `.kt` `.sh` `.bash` `.ps1` `.sql` `.tdl` | Read a file or inspect a specific line range. |
| [Table](dooc-docs/contents/md/catalog/table.md) | `.csv` `.tsv` | Use a header row or display every row as data. |
| [Subformat record](dooc-docs/contents/md/catalog/record.md) | Project-defined extensions | Inspect fields from a project schema. |
| [Calendar](dooc-docs/contents/md/catalog/calendar.md) | `.ics` | Browse dates and event details. |
| [PDF](dooc-docs/contents/md/catalog/pdf.md) | `.pdf` | Read a multipage document. |
| [HTML](dooc-docs/contents/md/catalog/html.md) | `.html` `.htm` | Try an interactive checklist. |

## Images, sound and motion

| Viewer | Extensions | Try it |
| --- | --- | --- |
| [Image](dooc-docs/contents/md/catalog/image.md) | `.png` `.jpg` `.jpeg` `.webp` `.gif` `.svg` | Zoom in on a diagram and compare image formats. |
| [Audio](dooc-docs/contents/md/catalog/audio.md) | `.mp3` `.wav` `.flac` `.ogg` `.oga` `.m4a` `.aac` | Seek in a waveform and loop a section. |
| [Video](dooc-docs/contents/md/catalog/video.md) | `.mp4` `.webm` | Play a short recording in two formats. |
| [Font](dooc-docs/contents/md/catalog/font.md) | `.ttf` `.otf` `.woff` `.woff2` | Try your own text at different sizes and weights. |
| [Lottie](dooc-docs/contents/md/catalog/lottie.md) | `.lottie` | Inspect layers and nested compositions. |
| [Photoshop](dooc-docs/contents/md/catalog/psd.md) | `.psd` `.psb` | Explore layer groups and the saved composite. |

## Maps and design

| Viewer | Extensions | Try it |
| --- | --- | --- |
| [Map](dooc-docs/contents/md/catalog/map.md) | `.geojson` `.gpx` `.kml` `.kmz` | Follow a route or browse KML folders. |
| [3D model](dooc-docs/contents/md/catalog/model.md) | `.glb` `.gltf` `.vrm` `.fbx` `.blend` `.obj` `.stl` `.ply` `.dae` `.3mf` `.3ds` `.drc` `.usd` `.usda` `.usdc` `.usdz` `.pcd` `.xyz` `.vtk` `.amf` `.wrl` `.vrml` | Explore glTF nodes or inspect a [three-axis gantry](dooc-docs/contents/md/catalog/blend.md). |
| [DXF](dooc-docs/contents/md/catalog/dxf.md) | `.dxf` | Read dimensions on a technical drawing. |

## Diagrams and text blocks

| Viewer | Extensions | Try it |
| --- | --- | --- |
| [Mermaid](dooc-docs/contents/md/catalog/mermaid.md) | `.mermaid` `.mmd` | Follow messages between components. |
| [Graph](dooc-docs/contents/md/catalog/graphth.md) | `.graphth` | Trace a workflow through labeled edges. |
| [Schema graph](dooc-docs/contents/md/catalog/schemath.md) | `.schemath` | Inspect table relationships. |
| [Callout](dooc-docs/contents/md/catalog/callouth.md) | `.callouth` | Highlight a short checklist. |
| [Term](dooc-docs/contents/md/catalog/termth.md) | `.termth` | Define a term for readers. |

[File viewers](dooc-docs/contents/md/file-viewer-plugins.md) explains how to change an assignment and how a viewer receives a file. The minimum reader shows Markdown and links to other files.
