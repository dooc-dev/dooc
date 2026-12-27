Start with `sync` for one feature, such as payment retries. Ask a coding agent with access to your code and guides to use the [handbook skills](dooc-docs/contents/md/web-mcp.md#project-skills).

> Use `sync` to reconcile the payment guide and the retry logic. The default is three attempts including the first. Check the failure cases too.

`sync` checks both sides, fixes differences and verifies the result. For a read-only review, ask for `code-docs-diff`. Once the guide and implementation agree, use [`struct`](dooc-docs/contents/md/code-and-docs.md#share-a-rule-with-struct) if changing the same rule still takes two edits.

## Choose a starting point

Find the row for your guides and the column for your code. A guide is **in dooc** when the owning manifest includes it in the document tree. An empty `dooc.yaml` can coexist with a complete guide outside the tree. Different features in one project can start in different cells.

![Six starting points lead to sync. Once they agree, struct can make code, docs and infrastructure as code (IaC) share one worker pool record.](dooc-docs/contents/svg/code-docs-workflow.svg)

| Start | What to do |
| --- | --- |
| **1 · No docs or code** | Agree on a user goal and an example of success. Run `dooc init`, write the spec, then use `d2c` to implement and test it. |
| **2 · Code only** | Run `dooc init` and use `c2d` to write a guide from verified behavior. |
| **3 · Existing spec outside dooc** | Use `import` to register the original spec, then `d2c` to implement it. |
| **4 · Existing docs and code** | Run `code-docs-diff` on the original files. Use `import` to bring the guides into dooc, then `sync` to resolve the differences. |
| **5 · Spec in dooc** | Use `d2c` to turn the examples and failure cases into tests and implement the contract. |
| **6 · Docs in dooc and working code** | Use `sync` after a change. Once both sides agree, decide whether a rule would benefit from `struct`. |

The terminal command `dooc init` creates an empty manifest. Skip it if the project already has one. The [`import` skill](dooc-docs/contents/skills/import/SKILL.md) creates a manifest when needed and adds existing guides to the [document tree](dooc-docs/contents/md/manifest.md#document-tree) in reading order. It preserves the files in place and skips pages already listed. You can stop after import to review the navigation.

## Read a semantic diff

> Use `code-docs-diff` to compare the payment guide with the retry logic in this working copy. Include the defaults and failure cases.

A semantic diff compares the code and docs **at one snapshot**. It works on a working copy, a chosen revision or a set of supplied files, even with no Git history. To review a pull request, follow each changed behavior into its counterpart, including files that stayed the same.

![At A the code retries twice and the guide promises three retries. At B only the guide has changed and the two agree.](dooc-docs/contents/svg/semantic-diff.svg)

Read across to see progress between revisions. Use `git diff` for changes to the implementation and [`dooc diff`](dooc-docs/contents/md/diff.md) for changes to the document. Read down to check agreement within either revision. In this example, three total attempts mean one initial request and two retries.

The default Markdown report identifies the snapshot, scope and counts. Each finding has an ID and evidence from the code and docs. A review of the retry feature might include these rows.

| ID | Behavior | Code | Docs | Finding |
| --- | --- | --- | --- | --- |
| R1 | Default retries | Two retries, `src/index.mjs:3–10` | Three retries, `guide/payments.md:4` | Conflict |
| R2 | Retry notification | No callback in `charge` | `onRetry` before each retry | Docs only |
| R3 | Attempt limit | Accepts `maxAttempts` | Missing from the payment guide and limits page | Code only |

Ask for JSON to pass the same results to another tool. The agent returns `snapshot`, `scope`, `differences`, `matched`, `undefined` and `unverified`. To track progress across two reviews, compare the same behaviors under the same conditions. Count new, remaining and resolved differences. A finding is resolved only after verifying agreement. Report any change in coverage separately.

## Decide what to change

Each behavior can have a different source of truth. For example, if three total attempts is the agreed limit, you can ask the agent to act on specific IDs.

> Use `c2d` for R1 and R3. Keep the three-attempt limit. Use `d2c` for R2 and test when the callback runs.

With `sync`, the agent chooses a direction for each behavior. It can document an option that readers cannot find or add code and tests for a missing feature. When the two sides conflict, the agent checks the agreed requirements, test results and actual behavior. It asks for a decision if the evidence leaves the choice open. Matching behavior needs no edits.

When neither side defines a requested behavior, establish the requirement first. When evidence is unavailable, keep the case unverified. For example, local retries alone cannot prove how long a hosted payment service retains a request ID.

## Share a rule with struct

After `sync`, the service and the payment guide both say **three attempts**. The service reads `maxAttempts` from a public policy file. The guide still spells out the number. If the default changes, someone has to remember to edit both files.

> Use `struct` for the default attempt limit. Make the service and the payment guide use one definition. Keep the current behavior and explain how the first attempt counts.

The agent checks agreement again for that rule. If the two sides disagree, use `sync` to resolve the difference first. If the agent cannot verify the behavior, it leaves the rule alone and reports the missing evidence.

Here the service already reads `policy/retry.json`. The guide can [embed that file](dooc-docs/contents/md/embeds.md) and explain what the field means.

```md
![Default attempt limit](policy/retry.json)

The first request counts toward `maxAttempts`. Each retry uses one more attempt.
```

Now a maintainer edits just the policy. To verify the connection, change the limit in a disposable copy, render the guide again and simulate repeated failures. The displayed limit and the number of attempts should change together. Run the original tests with the agreed policy in place.

## Control code and infrastructure from a record

When readers need to edit a rule, use a [subformat](dooc-docs/contents/md/subformats.md). Open [Worker capacity](dooc-docs/contents/skills/struct/assets/workers/capacity.md) to try a complete example.

> Use `struct` for the preview pool. Make the dooc capacity table, job dispatcher and Terraform plan use the same worker count. Preserve the current count and show the plan without applying it.

The [example manifest](dooc-docs/contents/skills/struct/assets/workers/dooc.yaml) registers `.pool` as JSON and selects `preview.pool`. The schema defines which values are valid. The saved record sets the desired capacity.

| Consumer | How it uses `replicas` |
| --- | --- |
| dooc | The editor checks the value on save. The guide renders the record as a table. |
| Application | The dispatcher divides jobs among that many workers. |
| Infrastructure as code | Terraform reads the file at plan time and plans that many worker resources. |

Try changing the count in a local copy and running the example again. Saving the record changes the input for the next run. Deployment remains a separate operation.

## Choose a source for each rule

| If the rule describes… | Share it through dooc |
| --- | --- |
| Valid states and relationships | Use [schemas and references](dooc-docs/contents/md/records.md#shared-definitions) for record forms and application validation. |
| An API | Use the same [OpenAPI file](dooc-docs/contents/md/embeds.md#openapi) for the reference and contract tests or client generation. |
| A decision table | Embed the [CSV or TSV](dooc-docs/contents/md/embeds.md#tables) that the application or tests read. |
| Existing configuration or a working example | [Embed the source](dooc-docs/contents/md/embeds.md#source-code) where readers need it. |

Keep private settings and Terraform state out of published files. Choosing fields or lines only changes what readers see in that view. Use `struct` one rule at a time. When both sides already read the same source, there is nothing to change.
