A `graphth` fence defines nodes and their relationships. The `@` suffix groups the first two nodes inside the same region. The dashed return path shows where a reviewer can request changes.

```graphth Review cycle
[draft]: Write @Author
[check]: Check @Author
[read]: Review @Reader

[draft] -> [check]
[check] -> [read]: ready
[read] --> [draft]: revise
```

See how the [file-based graph](dooc-docs/contents/md/catalog/graphth.md) uses the same edge notation.
