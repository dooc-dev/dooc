---
name: sync
description: Keep human-readable docs, dooc.yaml, and working code consistent when neither docs nor code takes priority. Use for a dooc sync or to introduce dooc to an existing project.
---

# Sync a project with dooc

Work in the user's target repository. The dooc MCP server supplies this workflow and reference material. Its handbook is separate from the project being edited.

## Establish the project's dooc workflow

1. Inspect the repository instructions, package and task files, existing guides, and manifests. Identify how contributors run the project and which manifest owns the requested area. Reuse working setup, including named or nested manifests.
2. If contributors have no way to manage dooc, add the smallest reproducible setup that fits their tools. For example, in a Node project use its package manager to add `@dooc-dev/dooc` as a development dependency and expose editor and check scripts. In a project with a tool manager or task runner, use its existing conventions. Avoid adding a second package manager or requiring a global install.
3. If no manifest exists, run `dooc init` in the appropriate directory. Set `document.title` and point `document.url` at the best existing introduction. Add relevant guides under `document.children`, each wrapped in `document`, with paths relative to the manifest. If the project lacks a guide, write a short one from a working example. Make the local equivalents of `dooc editor run .` and `dooc check` easy for contributors to find.

## Resolve each difference

Start with the requested change or, for a general sync, the project's main user journeys. Follow each from the document tree through the instructions and examples to the implementation and tests. Look for missing steps, broken paths, incorrect defaults, and differences in intended outcomes.

- Use explicit user decisions and accepted requirements to identify intent. Use tests, recent changes, and observable behavior to check it. File age alone cannot decide which side is right.
- Repair a regression in code and cover it with a test. Update stale instructions when the behavior changed intentionally. Fix navigation when the right information exists but readers cannot find it.
- Keep planned work distinct from current behavior. If evidence supports incompatible outcomes, explain the concrete choice and ask about that point while finishing independent fixes.

Write for the person performing the task. Explain what to do, why it matters, and what success looks like. Link to maintained sources where useful. Preserve the project's language and unrelated work.

Run the project's dooc check and relevant tests. Follow the updated navigation and try the documented example where safe. Report what now agrees, how you checked it, and any unresolved decisions or unverified steps. Leave already consistent content alone.
