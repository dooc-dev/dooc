---
name: d2c
description: Implement documented behavior in code and tests. Use for dooc docs-to-code work when the user wants the documentation to decide how the product should behave.
---

# Docs to code

Work in the user's target repository. Read its instructions, the relevant pages selected by the owning manifest and their linked specifications and examples. If the user selects findings from a semantic diff, recheck those behaviors in the current snapshot and limit edits to that scope. The hosted dooc handbook describes dooc itself.

1. Identify the reader's task and derive observable acceptance criteria from the current documentation. Include inputs, defaults, expected output, and documented failure cases. Treat proposals and future work as out of scope unless requested. If two requirements conflict, explain the choice before changing the disputed behavior.
2. Try the documented steps against the implementation where safe. Trace mismatches to the code, configuration, and tests that control the outcome. Add or adjust focused tests that express the documented contract.
3. Make the smallest implementation changes that satisfy that contract. Preserve the documented intent. Never weaken a promise to make a failing implementation look correct. Repair `dooc.yaml` paths, titles, or links when needed so readers can find the authoritative guide. Keep unrelated edits intact.
4. Run the affected tests and the project's `dooc check` for the owning manifest. Repeat the documented example as a reader would. Report which expectations now pass, what changed, and any blocked or unverified behavior.
