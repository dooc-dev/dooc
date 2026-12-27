---
name: code-docs-diff
description: Run a read-only semantic diff between docs and implemented behavior at one snapshot. Find conflicting claims, missing features and undocumented behavior, even in unchanged files.
---

# Compare code and docs

Review the user's target project and follow its instructions. The hosted dooc handbook describes dooc itself. Keep the review read-only. Do not initialize a project, edit files, run a sync or save a report. Return the findings in the conversation.

## Identify the snapshot

Use the requested revision or the current working copy. Record the revision if known, local changes or drafts included, and the feature or files reviewed. Label partial inputs. A Git or document diff can narrow the scope of a review. Check both sides at the selected snapshot, including unchanged counterparts. A semantic diff requires no history.

## Compare in both directions

For a general review, start with the main user journeys. Follow the owning manifest to its pages, linked specifications and examples. Also check existing guides outside the document tree. A missing manifest alone says nothing about whether documentation exists.

1. **Docs to code.** Turn each current promise or example into a concrete input, conditions and expected result. Trace the public entry point through configuration and implementation. Check tests and try the example when safe and read-only.
2. **Code to docs.** Independently inspect the public options, defaults, outputs, limits and errors in scope. Look up each behavior in the guides and examples, including aliases and alternate names.

Compare the same version, configuration and audience. Ignore equivalent wording, internal details and explicitly planned work. Before claiming something is missing, check the relevant entry points or documentation beyond the first match. A failed keyword search alone is insufficient.

## Report the snapshot

Default to Markdown. Give the snapshot, scope and counts of confirmed differences, matched behaviors and unverified cases. Show one row per difference, highest user impact first, with columns for ID, behavior, code, docs and finding. Keep IDs stable for follow-up requests in this review.

| Finding | Evidence |
| --- | --- |
| Conflict | The same conditions produce a different result from the documented one. |
| Docs only | The docs promise behavior that the implementation lacks. |
| Code only | The implementation exposes a public behavior that the docs omit. |

For each finding, show what the docs say, what the code does and how this affects the user. Cite project-relative paths and line numbers on both sides. For a missing side, name the places checked. Leave the choice of which side to change open.

Count agreement only when both sides were checked. If a requested behavior is absent from both, mark it undefined. Separate inaccessible or inconclusive evidence as unverified. Neither case counts as a match or a difference. If no differences are confirmed, say what you verified and where coverage ends.

When asked for JSON, return one object with `snapshot`, `scope`, `differences`, `matched`, `undefined` and `unverified`. Each difference has `id`, `behavior`, `kind` (`conflict`, `docs-only` or `code-only`), `code`, `docs` and `impact`. Include evidence and locations or search boundaries in the code and docs fields. Use arrays of behavior descriptions for the other results, including the reason for each unverified case.

If asked to compare two reviews, match behaviors and conditions across snapshots. Report new, resolved and remaining differences within common coverage. Verify agreement before calling a difference resolved. Report changes in coverage separately.
