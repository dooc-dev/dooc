A page is a Markdown file. dooc accepts a fixed subset of Markdown and reports anything else as an error instead of dropping it.

A page has no front matter: a leading `---` block is an error. Its title and its position in the tree are set in [dooc.yaml](dooc-docs/contents/md/manifest.md), and a translated page takes its language from its `locales/<language>/` path.

## Choose the right source

| Content | Use | Guide |
| --- | --- | --- |
| Explanation and navigation | Markdown pages | This page |
| Relationships and reusable blocks | Graph, schema, term and callout blocks | [Diagrams and blocks](dooc-docs/contents/md/blocks.md) |
| Code, data and existing files | File embeds | [File embeds](dooc-docs/contents/md/embeds.md) |
| Images, HTML and other visual media | Media assets | [Images, video and HTML](dooc-docs/contents/md/media.md) |
| A repeatable set of fields | Schema-backed records | [Structured records](dooc-docs/contents/md/subformats.md) |
| Alternative language or appearance | Locale and theme files | [Themes and languages](dooc-docs/contents/md/variants.md) |

## Text

Larger headings have more space above them, and top-level (`#`) headings have a vertical bar. Each heading's arrow folds or expands its section, including its lower-level headings; the link button copies the section URL. Folding changes only the view, not the Markdown source.

Paragraphs take **bold**, *emphasis*, `inline code`, and [links](README.md).

> A quote keeps its own block, including **inline** formatting.

- Unordered item
- Item with a nested list
  - Nested item

1. Ordered item
2. Second item

| Column | Other column |
| ------ | ------------ |
| Cell   | `code` cell  |

## Links

| Target   | Syntax                                               | Result                                             |
| -------- | ---------------------------------------------------- | -------------------------------------------------- |
| Page     | `[Blocks](contents/md/blocks.md)`                    | [Blocks](dooc-docs/contents/md/blocks.md)                    |
| Heading  | `[Text](contents/md/markdown.md#text)`               | [Text](dooc-docs/contents/md/markdown.md#text)               |
| Figure   | `[the workflow](contents/svg/workflow.svg)`          | [the workflow](dooc-docs/contents/svg/workflow.svg)          |
| Term     | `[workspace](contents/termth/workspace.termth)`      | [workspace](dooc-docs/contents/termth/workspace.termth)      |
| Record   | `[a feature](contents/feature/mcp-subformat-tools.feature)` | [a feature](dooc-docs/contents/feature/mcp-subformat-tools.feature) |
| External | `[example](https://example.org/)`                    | [example](https://example.org/)                    |

Local paths are relative to `dooc.yaml`, never to the current page. Query strings are not allowed on local paths.

Use the link button beside a heading to copy its exact address. Each heading on a page has a unique fragment. For example, three headings named `Setup`, `Setup` and `Setup 1` get `#setup`, `#setup-1` and `#setup-1-1`. When you rename a heading, the editor checks links to it on the same page against your draft.

If you rename a heading in an embedded Markdown file, the editor also checks links from the containing page against the new heading before you save.

## Code fences

Any fence label is valid. Known languages are highlighted; unknown labels render as plain text.

```typescript
const formats = ["Markdown", "HTML", "SVG"];
```

```diff
- old line
+ new line
```

The labels `callouth`, `graphth`, `schemath`, `termth`, `mermaid`, `csv`, and `tsv` render as [blocks](dooc-docs/contents/md/blocks.md) and must sit at the top level of the page.

## HTML

A small set of HTML tags covers layout that Markdown cannot express, such as a centered logo or a row of badges in a README. The same source renders on GitHub.

| Tag                                         | Attributes                         | Use                                      |
| ------------------------------------------- | ---------------------------------- | ---------------------------------------- |
| `div`, `p`, `h1` to `h6`                    | `align`: `left`, `center`, `right` | Align the content                        |
| `details` with `summary`                    | `open`                             | Fold the content                         |
| `a`                                         | `href`                             | Link an image or text                    |
| `img`                                       | `src`, `alt`, `width`, `height`    | Place an image inside text               |
| `picture` with `source`                     | `media`, `srcset`                  | Choose an image for light or dark themes |
| `br`, `sub`, `sup`, `kbd`, `b`, `strong`, `i`, `em` | None                       | Format text                              |

Leave a blank line after an opening tag to use Markdown inside it. Quote attribute values and close every tag. Comments do not appear on the page.

Local image paths are relative to `dooc.yaml`. Remote images require HTTPS. An HTML export built with `--url-preview embed` does not load remote images and shows their `alt` text instead.

## Not accepted

| Input                             | Use instead                                  |
| --------------------------------- | -------------------------------------------- |
| Other HTML tags and attributes    | Embed an `.html` file, or escape `<` as `\<` |
| An image inside a sentence        | Put `![](file)` in its own paragraph         |
| Code or tables inside a list item | Move them out of the list                    |
| `::directive` lines               | A file link or a block code fence            |
| `doc:` links                      | A Markdown file link                         |
| Strikethrough, footnotes, rules   | Not supported                                |
