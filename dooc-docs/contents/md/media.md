Visual files render in place. The alt text becomes the caption.

Uploaded SVGs and other visual files preview automatically when they enter the visible area. Large previews load separately to keep the page responsive. If a preview fails to load, it tries again automatically while visible. Scrolling away pauses retries.

**Expand** opens a floating preview. Drag its title bar to move it or its lower-right corner to resize it. You can also focus either handle and use the arrow keys. Images open in a window fitted to their proportions. Scroll the wheel over the image to zoom around the pointer and drag with the middle mouse button to pan when zoomed. You can keep editing the document while the preview is open. Select the close button or press **Esc** inside the preview to close it.

Select **Open in new tab** to view a file on its own. The tab runs a separate instance of the selected [file viewer](dooc-docs/contents/md/file-viewer-plugins.md). For example, opening an HTML figure leaves the entries and selections in the original figure intact.

Keep the editor or reader and its workspace open to see saved changes in the new tab. The tab follows the original file even if you switch pages or workspaces. Media opened from an exported HTML document stays as it was at export.

## Images

Images and SVG figures in document text scale to the width of the text column, even when the original is smaller. When the editor or reader can determine an image's dimensions, it reserves space at the correct aspect ratio before the preview loads. This keeps the text below the image in place as you scroll.

| Format | Embed                                                            |
| ------ | ---------------------------------------------------------------- |
| SVG    | `![From source to a shared document](contents/svg/workflow.svg)` |
| PNG    | `![Preview coverage](contents/png/coverage.png)`                 |
| JPEG   | `![JPEG export](contents/jpg/coverage.jpg)`                      |
| WebP   | `![WebP export](contents/webp/coverage.webp)`                    |
| GIF    | `![A small loading indicator](contents/gif/activity.gif)`        |

![From source to a shared document](dooc-docs/contents/svg/workflow.svg)

![Preview coverage](dooc-docs/contents/png/coverage.png)

![JPEG export](dooc-docs/contents/jpg/coverage.jpg)

![WebP export](dooc-docs/contents/webp/coverage.webp)

![A small loading indicator](dooc-docs/contents/gif/activity.gif)

An SVG's `<title>` and `<desc>` name and describe the figure. SVG files saved from draw\.io, including editable `.drawio.svg`, are accepted as they are. The SVG and PNG above have dark [theme variants](dooc-docs/contents/md/variants.md).

## Video

![A three-step document workflow](dooc-docs/contents/mp4/workflow.mp4)

![The same workflow in WebM](dooc-docs/contents/webm/workflow.webm)

## HTML

When a reader opens an embedded HTML figure, its JavaScript runs automatically inside a sandboxed iframe. The figure can update its own controls. The browser isolates it from the reader page and its cookies. Put the JavaScript directly in the figure's HTML to keep its controls working in an offline export.

Use **Expand** to work with the same figure at a larger size. You can type, tap buttons and scroll inside it. Entries and selections stay in place when you expand the figure and when you return to the page. The lower-left controls change the scale. Select the percentage to reset it.

A leading comment names the figure:

```html
<!--fig
title: Release note
desc: A responsive release note with feature cards.
-->
```

![Release note](dooc-docs/contents/html/note.html)

## PDF

![Two-page team meeting notes](dooc-docs/contents/pdf/meeting-notes.pdf)

## DXF

![Dimensioned mounting plate with top and section views](dooc-docs/contents/dxf/mounting-plate.dxf)

A link to a visual file opens its preview: [open the drawing](dooc-docs/contents/dxf/mounting-plate.dxf).
