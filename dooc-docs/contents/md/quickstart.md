Create a page, embed a file, and share the result. To open a new workspace in the editor, follow [Getting Started](dooc-docs/contents/md/index.md#getting-started).

## Add your first page

1. Use **Add a page** in the document tree and create a Markdown page named **Overview**.
2. Put the text below in its source editor.
3. Save with **Ctrl+S** and wait for the saved state. Auto save is on by default.

```markdown
This handbook keeps the team's decisions close to the work.

## First review

- Name an owner for the document.
- Add the information a reader needs first.
- Review the page before sharing it.
```

The tree provides the page title. Use headings inside the page for its sections. The [screen layout](dooc-docs/contents/md/ux-layout.md) identifies the source editor and preview; [Using the editor](dooc-docs/contents/md/editor.md) explains saving and diagnostics.

## Add one source file

Upload a small text file through **Files**, or create one inside the workspace. Copy its project-relative path and embed it on its own line:

```markdown
![Review notes](contents/txt/review.txt)
```

Replace the example path with the file you actually created. Paths resolve from the manifest's folder, not from the Markdown file. See [File embeds](dooc-docs/contents/md/embeds.md) for tables, code and other formats.

## Check and build

Save the page. In a terminal, run these commands from the project folder containing `dooc.yaml`.

```sh
dooc check
dooc reader embed
```

Fix reported errors before building. Open `build/index.html` to review the result. It is a document snapshot; further source edits require another build.

## Choose the next step

| Next task | Guide |
| --- | --- |
| Add diagrams and reusable blocks | [Blocks](dooc-docs/contents/md/blocks.md) |
| Add a board of validated records | [Structured records](dooc-docs/contents/md/subformats.md) |
| Hand off editable source files | [Publish and integrate](dooc-docs/contents/md/publishing.md) |
| Open a realistic example | [Sample workspaces](dooc-docs/contents/md/samples.md) |
| Inspect syntax without a tutorial | [Reference](dooc-docs/contents/md/reference.md) |
