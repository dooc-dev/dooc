# Features

Choose a demonstration below, or inspect the feature records to see what has shipped and what is still planned. Return to the [playground home](contents/md/start.md) for the complete page directory.

| Page | Try |
| --- | --- |
| [Editing playground](contents/md/playground.md) | Edit and save Markdown, fold headings, inspect diagnostics, format JSON, and compare themes |
| [Form controls](contents/md/form-controls.md) | Edit every field type, change schemas, and switch records between cards, lists, and tables |
| [History playground](contents/md/history.md) | Compare main and example, inspect changes, and browse document versions |
| [Formats](contents/md/collections.md) | Resize image grids, switch views, filter by folder, and inspect code, diagrams, and tables |
| [Library](contents/md/library.md) | Follow references, preview links, and inspect the sample project skill |
| [Local integrations](contents/md/integrations.md) | Edit a ticket, review a pull request, reply to a conversation, and try demo sign-in |
| [Project delivery](contents/md/atlas.md) | Follow a complete linked record model across JSON, YAML, and TOML |

**Features → Iframe test page** opens the local embedded website while the development server runs. Compare it in light and dark themes. **Features → dooc.dev** exercises an external website and its framing policy.

## Feature status

These are the repository's feature records, not a claim that every planned feature works. **Shipped** records describe available behavior; **Planned** and **Missing** identify gaps. Search by name, filter by status or area, change the view, and expand a record to read its summary. Open **Features → Feature records** for the dedicated collection page.

![](contents/json/feature.schema.json?view=list&title=Feature%20status)

## Editor, reader, and connected features

The editor and reader playgrounds have separate files. To try both applications on a shared copy of the handbook, run `mise run tmp` from the repository root. The [workspace guide](contents/md/workspaces.md) covers panes, branches, collaboration and remote workspaces. [Settings](contents/md/manifest-editor.md) covers document structure, formats and libraries.

[LLM chat](contents/md/llm.md), [external Git workspaces](contents/md/workspaces.md), and [MCP clients](contents/md/web-mcp.md) use connections you choose. The local plugin demos need no external account. Release automation and the security controls marked as gaps are described in the reference and feature records rather than simulated as working features.
