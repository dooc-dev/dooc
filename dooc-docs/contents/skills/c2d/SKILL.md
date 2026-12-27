---
name: c2d
description: Update human-readable documentation and dooc.yaml from verified implementation behavior. Use for dooc code-to-docs work when working code takes priority.
---

# Code to docs

Work in the user's target repository. Read its instructions and find the implementation, tests and existing guides, including pages outside dooc. Use the hosted dooc handbook only as a reference for dooc. If the user selects findings from a semantic diff, recheck those behaviors in the current snapshot and limit edits to that scope.

1. Trace the user-facing behavior from its entry point. Check defaults, options, prerequisites, output, and likely errors against the code and tests. Try a representative example where safe. Distinguish supported behavior from incidental details and flag suspected regressions instead of presenting them as guarantees.
2. Reuse the owning manifest, including named or nested manifests. If none exists, run the project's `dooc init` once. Reuse existing pages in place or create the first guide in the project's language and style. Start from what the reader wants to do. Show a working example, the result to expect, and any recovery step the reader needs. Link to maintained examples. Keep plans and unreleased behavior clearly labeled.
3. Align the owning `dooc.yaml` with the guide. Check the page title, position, and manifest-relative paths. Add a missing page under the appropriate `document.children` entry and repair incoming links. Keep application code, tests, and runtime settings unchanged.
4. Run the project's `dooc check` for the manifest and follow the navigation to the updated page. Compare its example with the observed result. Report what readers can now find, the evidence used, and anything you could not verify.
