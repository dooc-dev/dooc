---
name: import
description: Bring existing project documentation into dooc by registering the original files in the document tree. Use for adopting dooc or adding unlisted guides while preserving their content.
---

# Import existing docs

Work in the user's target project and follow its instructions. The dooc handbook describes dooc itself. Limit changes to the owning manifest and keep the original pages, assets, code and tests intact.

1. Find the requested guides, their entry point, linked material and intended reading order. Check for an existing `dooc.yaml`, named manifests and included documents. Identify which pages are already reachable. If there are no guides to import, report that and stop.
2. Reuse the owning manifest. If none exists, run `dooc init` with the project's tools in the folder that owns the sources. Respect project boundaries and ignore rules. Report inaccessible or excluded files separately.
3. Register the original pages using manifest-relative `url` paths. A new tree can start at the existing introduction or use an automatic table of contents. Add each remaining page under the appropriate `document.children` as a `document` with a title and URL. Preserve existing navigation, settings and comments. Keep supporting assets with their pages. Skip already registered entries so a second import is a no-op.
4. Run `dooc check` for the selected manifest and follow the new navigation. Check links and embeds against the manifest's folder. Report pages added, skipped or blocked, and any references that need a separate edit. Leave content changes and reconciliation with code to the user's next request.
