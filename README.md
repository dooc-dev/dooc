# Orchestrate any file as a lemma of software for any intelligence

Intelligence has become cheap, and so has producing solutions. Understanding and verifying them has not. Understanding takes the right abstraction for each problem, and correctness has to be something you can check. If we break software down into lemmas, each one needs a representation that works for intelligence and behavior that works for the system.

That is why we built dooc. dooc orchestrates files, the lemmas of software, and gives each format its own way of being displayed and processed. A single document carries a schema that sets verifiable boundaries on behavior, while also presenting itself in a form that any intelligence can understand. dooc is software for working with abstractions, not data.

## What is this?
In practice, dooc turns the Markdown, diagrams, tables, 3D models and typed records in your repository into one workspace that people and AI agents can read and edit.

![Adding a diagram, a CSV table and a typed policy record to one page in the dooc editor, then entering a limit that the schema rejects and correcting it](dooc-docs/contents/gif/editor.gif)

## Install

| Method   | Command                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------- |
| curl     | `curl -fsSL https://github.com/dooc-dev/dooc/releases/latest/download/install.sh \| sh`           |
| mise     | `mise use -g github:dooc-dev/dooc@latest`                                                         |
| Homebrew | `brew install dooc-dev/tap/dooc`                                                                  |
| npm      | `npm install -g @dooc-dev/dooc` (Node.js 22 or later)                                             |

## Initialize and run

```sh
dooc init # first time only
dooc editor run .
```

## Add MCP

```sh
# Claude Code
claude mcp add dooc -- dooc editor run --mcp-transport stdio

# Codex
codex mcp add dooc -- dooc editor run --mcp-transport stdio

# OpenCode
opencode mcp add dooc -- dooc editor run --mcp-transport stdio
```

## Run Skills:

> /sync
