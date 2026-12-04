Visual files render in place. The alt text becomes the caption.

Uploaded SVGs and other visual files preview automatically when they enter the visible area. Large previews load separately to keep the page responsive; a **Retry** button appears only if loading fails.

**Expand** opens a figure in a near full-screen view. In an image, scroll the wheel to zoom around the pointer and drag with the middle mouse button to pan when zoomed. **Esc** or the close button returns to the page.

## Images

| Format | Embed                                                            |
| ------ | ---------------------------------------------------------------- |
| SVG    | `![From source to a shared document](contents/svg/workflow.svg)` |
| PNG    | `![Preview coverage](contents/png/coverage.png)`                 |
| JPEG   | `![JPEG export](contents/jpg/coverage.jpg)`                      |
| WebP   | `![WebP export](contents/webp/coverage.webp)`                    |
| GIF    | `![A small loading indicator](contents/gif/activity.gif)`        |

![From source to a shared document](contents/svg/workflow.svg)

![Preview coverage](contents/png/coverage.png)

![JPEG export](contents/jpg/coverage.jpg)

![WebP export](contents/webp/coverage.webp)

![A small loading indicator](contents/gif/activity.gif)

An SVG's `<title>` and `<desc>` name and describe the figure. SVG files saved from draw\.io, including editable `.drawio.svg`, are accepted as they are. The SVG and PNG above have dark [theme variants](contents/md/variants.md).

## Video

![A three-step document workflow](contents/mp4/workflow.mp4)

![The same workflow in WebM](contents/webm/workflow.webm)

## HTML

When a reader opens an embedded HTML figure, its JavaScript runs automatically inside a sandboxed iframe. The figure can update its own controls. The browser isolates it from the reader page and its cookies. Put the JavaScript directly in the figure's HTML to keep its controls working in an offline export.

Use **Expand** to work with the same figure at a larger size. You can type, tap buttons and scroll inside it. Entries and selections stay in place when you expand the figure and when you return to the page. Use the zoom buttons above the figure to change its scale.

A leading comment names the figure:

```html
<!--fig
title: Release note
desc: A responsive release note with feature cards.
-->
```

![Release note](contents/html/note.html)

## PDF

![Two-page team meeting notes](contents/pdf/meeting-notes.pdf)

## DXF

![Dimensioned mounting plate with top and section views](contents/dxf/mounting-plate.dxf)

A link to a visual file opens its preview: [open the drawing](contents/dxf/mounting-plate.dxf).
