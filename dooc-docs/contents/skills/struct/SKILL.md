---
name: struct
description: Use dooc subformats, schemas and file embeds to make one resource drive documentation and application code, infrastructure as code (IaC), or automation. Use after agreement when a rule still requires multiple edits.
---

# Share a rule through dooc

Work in the user's target project and follow its instructions. For a review or proposal, describe the candidates and stop before editing.

## Confirm agreement

Check the current implementation and the guide under the same conditions. Trace the documented examples to the public entry point and check the effective defaults, overrides, results and failure cases back against the guide. Reuse evidence from `sync` if it still covers this snapshot and scope.

Proceed only when the requested behavior is verified on both sides. If a claim conflicts or is missing, show the evidence and leave reconciliation to `sync`. If evidence is missing, say what remains unverified. Leave the affected scope unchanged in either case.

## Trace the rule

Follow parent and child manifests to find the `dooc.yaml` or named manifest that owns the page. Inspect its document tree, embeds, `json_subformats` and `system.format` sources. Trace the same rule through the application, build, tests or IaC to the effective value. Check overrides, units and environment. Equal values can represent independent decisions. A desired replica count and the number of healthy workers are different facts.

If the scope is broad, work one independently testable rule at a time. If all consumers already share a source, or sharing would expose private data or couple unrelated decisions, leave that rule alone and explain why.

## Choose how dooc will present the source

Prefer a source the project already consumes. If none is reusable, extract the smallest shared decision. Choose by how people need to work with it.

| Rule | dooc view | System use |
| --- | --- | --- |
| Editable limits, policies or environments | A typed subformat record, card or filtered collection | Load the saved record in the application, build or IaC module. |
| Allowed values and relationships | A registered schema page and record forms | Validate against the same schema. Reuse common constraints with `$defs` and `$ref`. |
| API operations | Embed the actual OpenAPI JSON or YAML file | Feed that contract to the project's client generator or contract tests. |
| Decision tables and examples | Embed a CSV or TSV with `#H` | Read the same rows in a lookup or parameterized test. |
| Existing configuration or runnable source | Embed the file, or a stable excerpt with `#L2-L8` | Keep the original module, pipeline or command as the consumer. |

Use `![caption](path)` on its own line, relative to the owning manifest. Keep the guide's explanation, units and failure cases. Register the page in the existing document tree if needed. Remove the duplicate maintained rule. An equality test between two copies still leaves two edits.

## Connect a typed record

Reuse a suitable subformat first. For a new one, merge the relevant fields into the owning manifest. For example, a worker pool saved as JSON can use this declaration.

```yaml
system:
  format:
    pool:
      files: [preview.pool]
json_subformats:
  - ext: pool
    format: json
    schema: pool.schema.json
```

Define the agreed fields and constraints in the schema. Put the actual value in the record. Embed `![Capacity](preview.pool)` for one pool or `![Pools](pool.schema.json?view=table&fields=name,replicas)` for the collection. For a board, add a child document with `subformat: pool`. A fenced example stays in the page and never becomes a saved record.

Wire each consumer to the same file. For example, read `replicas` for dispatch and feed Terraform's resource count from `jsondecode(file("${path.module}/preview.pool")).replicas`. If the consumer requires another format, generate it deterministically during the build and check regeneration. Preserve existing defaults, overrides, errors and packaging.

The optional [worker example](assets/workers/capacity.md) includes its own manifest, schema, record, dispatcher and Terraform module. With dooc MCP, list the files for `struct` and read them under `skill://struct/assets/workers/`. Adapt the pattern to the target project.

## Keep publication and execution separate

Check the whole file and source export before publishing. Field filters and line ranges only change the view. Keep secrets, private inputs, state and plan artifacts out of dooc. Validate saved inputs before use. For IaC, inspect the intended environment and compare plans in an isolated setup with no live changes. A struct request alone never authorizes apply, deploy or updates to external services.

## Prove the result

Run the affected tests and `dooc check` for the owning manifest. Inspect the rendered guide and repeat the original example. Preserve independent tests of the agreed behavior. In a disposable copy where safe, change just the shared value, rebuild as needed and verify that the dooc view and every consumer follow. For typed records also try an invalid value and confirm validation stops it before execution. Keep the agreed value in the working project.

Report the one place to edit next time, how each consumer uses it, what stayed the same and any unverified checks. If no useful duplication remains, finish without edits.
