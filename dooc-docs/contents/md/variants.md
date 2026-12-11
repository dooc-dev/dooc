A file can have a copy per theme and a page can have a copy per language. The copy sits at the same relative path under a prefix folder. Links and embeds never change.

| Variant     | Path                            | Applies to              | Fallback          |
| ----------- | ------------------------------- | ----------------------- | ----------------- |
| Theme       | `themes/<theme>/<path>`         | Any embedded local file | The original file |
| Translation | `locales/<ISO 639-3>/<path>.md` | Pages                   | The source page   |

## Themes

`light` and `dark` are the built-in themes. The sidebar theme picker changes the active preview pane. Select each pane in split view to compare the two themes side by side.

```text
dooc-docs/contents/svg/workflow.svg
themes/dark/dooc-docs/contents/svg/workflow.svg
```

An image:

![A theme-aware workflow](dooc-docs/contents/svg/workflow.svg)

![A theme-aware report](dooc-docs/contents/png/coverage.png)

A text file:

![](dooc-docs/contents/txt/palette.txt)

A diagram source:

![](dooc-docs/contents/mermaid/review.mermaid)

The sidebar header and browser tab use `document.icon`, with one SVG path or separate `light` and `dark` paths.

![The dooc icon](dooc-docs/contents/svg/_site.svg)

## Languages

```text
contents/md/variants.md
locales/jpn/contents/md/variants.md
```

The translated file is an ordinary page. Adding a language to a page in the editor creates this file from the source page.

Declare the offered languages and themes in `dooc.yaml` to have `dooc check` require them:

```yaml
system:
  default_lang: eng
  languages: [eng, jpn]
  themes: [light, dark]
```

Without the declaration, languages are discovered from the folders under `locales/`. This workspace ships no translation.
