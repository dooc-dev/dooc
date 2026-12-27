A fenced example lives in the page. The label following the opening backticks selects the syntax highlighting.

```typescript
const label = (title: string, host: string) => [title, host].join(" / ");
```

A `diff` fence is useful when the change matters more than the surrounding lines.

```diff
- const visible = items;
+ const visible = items.filter(item => item.published);
```

Use the [source viewer](dooc-docs/contents/md/catalog/code.md) with a file path when the example should follow changes to a separate file.
