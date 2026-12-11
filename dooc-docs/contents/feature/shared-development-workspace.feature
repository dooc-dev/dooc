name: Shared development editor and reader
area: Runtime
status: Shipped
priority: Normal
summary: |
  mise run docs opens the repository root handbook in place. mise run tmp opens a fresh copy of the current documentation and discards its edits on exit. Both start an editor and a read-only reader at their origin roots against the same working files. Saves appear in the reader, and application hot reload preserves edits during the run. The temporary task also exposes WebMCP in each tab and prints the separate native MCP ports.
  The single-application editor and reader tasks generate sample playgrounds. Their root sidebar and home page start with README.md, Getting Started, Concept, Usage, Specification, UseCases, and AGENTS.md. Features, Project delivery, Formats, and Library follow at the same level. Feature records retain shipped and open statuses, semantic collections expose every content group, and a sample project skill supports Library, LLM context, and MCP checks.
