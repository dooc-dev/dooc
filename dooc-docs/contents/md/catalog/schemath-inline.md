A `schemath` fence describes tables and keys. Each book refers to its author, and the status field lists the two permitted states.

```schemath Reading list
authors:
  id: pk
  name: string

books:
  id: pk
  author: fk(authors)
  title: string
  status: enum("draft"|"published")
```

A [schema graph file](dooc-docs/contents/md/catalog/schemath.md) can also group several related tables.
