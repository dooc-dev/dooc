A `mermaid` fence can hold a diagram directly in Markdown. Follow the two exits from the review step.

```mermaid
flowchart LR
  Draft --> Review
  Review -->|Approved| Publish
  Review -->|Needs work| Draft
```

Change an edge label in the editor to update the diagram. A [separate Mermaid file](dooc-docs/contents/md/catalog/mermaid.md) can be shared by several pages.
