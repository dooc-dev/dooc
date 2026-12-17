---
name: sync
description: Bring human-readable docs, dooc.yaml, and code into agreement, in whichever direction each difference needs. Use for a dooc sync or to introduce dooc to an existing project.
---

# Sync docs and code

Work in the user's target repository and follow its instructions. The dooc handbook served by the MCP server describes dooc itself, not this project. If the project has no `dooc.yaml`, run `dooc init` with the project's existing tools and list its pages under `document`.

## Decide the direction

Take the requested area or, for a general sync, the project's main user journeys. Compare what the docs say with what the code does, one behavior at a time.

| Docs | Code | Docs vs code | What to do |
| --- | --- | --- | --- |
| Exists | Missing | — | Implement the documented behavior and cover it with tests. |
| Missing | Exists | — | Write the docs from the behavior you verified. |
| Exists | Exists | No contradiction | One side is ahead. Bring the other side up to it. |
| Exists | Exists | Contradiction | Judge which side is right. Ask the user when you cannot. |

For a contradiction, judge which side is right from explicit user decisions, tests, recent changes, and observable behavior, then fix the side that is wrong. File age alone decides nothing. If you cannot decide, show the user the concrete choice and ask about that point only. Finish every difference that does not depend on the answer.

## Write good dooc documents

dooc orchestrates files of any format for any reader: people, AI assistants, and other systems all read the same sources.

- **Write in the form the content needs.** Keep reasoning in Markdown, measurements in CSV, and structure in a diagram. Each source stays in its own format and its own file.
- **Keep one source and refer to it.** Embed or link a file wherever a page needs it. Never copy its content into a second place. A change made once then reaches every page.
- **Order pages for the reader.** Arrange `dooc.yaml` so a newcomer can read from top to bottom. Let each page answer one question, so a reviewer or an AI assistant can open it directly.
- **Start from what the reader wants to do.** Show a working example and the result to expect, then explain why it matters.
- **Draw it as SVG.** Use an SVG figure whenever a structure, a flow, or a relationship would take more than a few sentences. Save it as its own file and embed it with `![what the figure shows](path/to/figure.svg)`. Give it a `<title>` and a `<desc>`, and keep its labels as text.

Write in the project's language and leave unrelated work alone.

## Finish

Run the project's `dooc check` and the relevant tests. Follow the navigation to each page you changed and try its example where safe. Report what now agrees, which direction you took for each difference, and anything left undecided or unverified.
