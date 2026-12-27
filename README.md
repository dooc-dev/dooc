<div align="center">

<a href="https://dooc.dev">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="themes/dark/dooc-docs/contents/svg/_site.svg">
    <img src="dooc-docs/contents/svg/_site.svg" alt="dooc" width="120" height="120">
  </picture>
</a>

# Orchestrate any file as a lemma of software  for any intelligence


<a href="https://www.npmjs.com/package/@dooc-dev/dooc"><img src="https://img.shields.io/npm/v/%40dooc-dev%2Fdooc?style=flat-square&amp;logo=npm&amp;label=npm&amp;color=ff8a4c" alt="npm version"></a> <a href="https://github.com/dooc-dev/dooc/actions/workflows/check.yml"><img src="https://img.shields.io/github/actions/workflow/status/dooc-dev/dooc/check.yml?branch=main&amp;style=flat-square&amp;logo=githubactions&amp;logoColor=white&amp;label=check" alt="Check status"></a> <a href="https://github.com/dooc-dev/dooc/blob/main/LICENSE"><img src="https://img.shields.io/github/license/dooc-dev/dooc?style=flat-square&amp;color=ff8a4c" alt="MIT license"></a> <a href="#add-mcp"><img src="https://img.shields.io/badge/MCP-ready-ff8a4c?style=flat-square&amp;logo=modelcontextprotocol&amp;logoColor=white" alt="MCP ready"></a>

**[Try the editor](https://editor.try.dooc.dev)** · **[Try the reader](https://reader.try.dooc.dev)** · **[Documentation](https://docs.dooc.dev)** 

![A payment service in the dooc editor: opening the page that claims a retry never charges twice, embedding its state diagram, source code and typed contract, then entering a retry limit that the schema rejects and correcting it](dooc-docs/contents/gif/editor.gif)


</div>

## Why dooc?

Intelligence has become cheap, and so has producing solutions. Understanding and verifying them has not, at least not by much. Understanding takes good abstractions, and correctness has to be something you can check. If we break software down into lemmas, each one should have a representation that works for intelligence and behavior that works for the system.

That is why we built dooc. dooc orchestrates files, the lemmas of software, and gives each format a foundation for how it is displayed and processed. A single document carries a schema that sets verifiable boundaries on behavior, while also presenting itself in a form that works for intelligence.

> **dooc is software for working with abstractions, not data.**

## Install

| Method   | Command                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------- |
| curl     | `curl -fsSL https://github.com/dooc-dev/dooc/releases/latest/download/install.sh \| sh`           |
| mise     | `mise use -g github:dooc-dev/dooc@latest`                                                         |
| Homebrew | `brew install dooc-dev/tap/dooc`                                                                  |
| npm      | `npm install -g @dooc-dev/dooc`                                                                   |

## Run

```console
$ dooc
✔ Manifest : /path/to/project/dooc.yaml (created)
✔ Editor   : http://localhost:3000/
✔ Reader   : http://localhost:3001/
```

## Add MCP

```sh
# Claude Code
claude mcp add dooc -- dooc mcp

# Codex
codex mcp add dooc -- dooc mcp

# OpenCode
opencode mcp add dooc -- dooc mcp
```

To work in a dooc workspace open in your browser, add the relay.

```sh
# Claude Code
claude mcp add dooc-relay -- dooc relay --stdio

# Codex
codex mcp add dooc-relay -- dooc relay --stdio

# OpenCode
opencode mcp add dooc-relay -- dooc relay --stdio
```

Ask the agent to connect to the page's URL, then open the link it returns. See [Web MCP](dooc-docs/contents/md/web-mcp.md#desktop-connections) for browser requirements and hosted relays.

## Run Skills

`dooc mcp` includes these skills. In Claude Code, run `/dooc:sync`.

| Skill                                              | What it does                  |
| -------------------------------------------------- | ----------------------------- |
| [`/sync`](dooc-docs/contents/skills/sync/SKILL.md) | Reconcile code and docs       |
| [`/d2c`](dooc-docs/contents/skills/d2c/SKILL.md)   | Docs to code |
| [`/c2d`](dooc-docs/contents/skills/c2d/SKILL.md)   | Code to docs    |
