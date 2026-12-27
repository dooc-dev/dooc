---
name: sync
description: Compare code and docs, resolve differences and verify agreement. Use for a dooc sync, starting a project from requirements or adopting dooc and reconciling existing work.
---

# Sync docs and code

Work in the user's target project and follow its instructions. The hosted dooc handbook describes dooc itself. Respect the requested scope. For a review alone, report the differences and stop before making any changes.

## Choose a starting point

Inspect the requested feature or, for a general sync, the project's main user journeys. Locate the guides and implementation independently. Check which pages the owning manifest actually includes. Even with an empty manifest, look for existing guides outside dooc. Apply the relevant row to each area in a mixed project.

| Docs | No implementation | Implementation exists |
| --- | --- | --- |
| None | 1. Establish the goal and acceptance criteria with the user. Initialize dooc, write the agreed spec, then implement it. | 2. Initialize dooc and document verified behavior (`c2d`). |
| Outside dooc | 3. Import the existing spec, then implement it (`d2c`). | 4. Compare the original docs and code before import. Import the guides, then resolve the differences. |
| In dooc | 5. Implement the documented contract and test it (`d2c`). | 6. Compare the current snapshot and resolve each difference below. |

Reuse the owning manifest, including named or nested ones. Initialize with the project's `dooc init` only if needed. To import, register the original files in reading order with manifest-relative URLs under `document` and `document.children`. Preserve existing entries, settings and source files. Skip duplicates.

## Decide per behavior

Use a semantic diff (`code-docs-diff`) to compare the same inputs and conditions in one snapshot. Trace current promises and examples to public entry points and tests. Independently check that public options, defaults, results and failure cases are documented. Include unchanged files. Exclude plans unless requested. For selected findings from a previous report, recheck their evidence and keep the edits within those findings.

| Result | Action |
| --- | --- |
| Code only | Write or update the guide from verified behavior (`c2d`). |
| Docs only | Implement the promised behavior and cover it with tests (`d2c`). |
| Conflict | Determine which side should change from the evidence below. |
| Matched | Leave both sides alone. |
| Neither exists | Establish intent for a requested new behavior before writing a spec. |
| Unverified | Identify missing evidence. Leave the case open until it can be checked. |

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

Run the project's `dooc check` and the relevant tests. Follow the navigation to each page you changed and try its example where safe. Compare the resulting snapshot again. Report the starting point, what now agrees, which direction you took for each difference, and anything left undecided or unverified.

Stop at agreement. Two independently maintained definitions can agree. Leave them in place unless the user also requests `struct` to share a definition. In that case, finish verification for the requested scope before starting that separate step.
