The leading dot in `.feature` identifies a registered record type. This example lives in the page and uses the project's feature schema.

```.feature
name: Keyboard navigation
area: Runtime
status: Planned
priority: Normal
summary: Let readers move between examples with the arrow keys.
```

Try changing `status` in the editor. The [schema](dooc-docs/contents/json/feature.schema.json) allows `Missing`, `Planned` and `Shipped`. A saved [record file](dooc-docs/contents/md/catalog/record.md) can also appear on a board.
