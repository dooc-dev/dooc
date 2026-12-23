# Orchestrate any file for any intelligence

## Install

| Method   | Command                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------- |
| curl     | `curl -fsSL https://github.com/dooc-dev/dooc/releases/latest/download/install.sh \| sh`           |
| mise     | `mise use -g github:dooc-dev/dooc@latest`                                                         |
| Homebrew | `brew tap dooc-dev/dooc https://github.com/dooc-dev/dooc`, then `brew install dooc-dev/dooc/dooc` |
| npm      | `npm install -g @dooc-dev/dooc` (Node.js 22 or later)                                             |

## Initialize and run

```sh
dooc init # first time only
dooc editor run .
```

## Add MCP

Run in a project folder that has `dooc.yaml`. Your agent starts the server when it needs it.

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

## Editor

> Start dooc

![Moving a callout into a shared file, adding it and an image to another page, then dragging a record card to a new status in the dooc editor](dooc-docs/contents/gif/editor.gif)
