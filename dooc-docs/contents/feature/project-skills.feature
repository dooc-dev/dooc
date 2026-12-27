name: Project skills over MCP
area: MCP
status: Shipped
priority: Normal
summary: |
  system.skills explicitly publishes project-authored SKILL.md directories through skills/list, skills/get, resources/read and the read-only skills tool. The native MCP service, browser Worker and relay share project boundaries, ignored-file rules, symlink rejection and file limits. ZIP exports retain supporting files without executing skill code.
  dooc mcp serves the workspace over stdio together with the skills bundled in the CLI. A project skill with the same name takes precedence. All MCP services support the 2026-07-28 revision and earlier clients.
  The Skills library lists the selected manifest's configured entries with searchable descriptions, expandable instructions, and source links. The editor can explicitly attach a selected skill to an LLM message; supporting files must be selected separately.
  The handbook's sync skill chooses among six starting points based on the available docs and implementation. Import registers existing pages in place. The code-docs-diff skill compares behavior at one snapshot and reports conflicts, one-sided gaps and verification limits in Markdown or JSON without editing files. The c2d and d2c skills can address selected findings.
  Sync stops at verified agreement. The separate struct skill uses dooc records, schemas and native file embeds to share matching rules across guides, applications and infrastructure as code. Its worker example uses a single pool record for a capacity table, job dispatch and a local Terraform plan. Unresolved or unverified rules stay unchanged.
