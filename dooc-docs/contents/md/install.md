The standalone executable runs on Linux (glibc) and macOS, on x64 and arm64. It needs no Node.js, npm, or Bun and includes the editor, fonts, syntax grammars, and Japanese proofreading dictionary. Windows and musl Linux are not built.

## Install

| Method   | Command                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------- |
| curl     | `curl -fsSL https://github.com/dooc-dev/dooc/releases/latest/download/install.sh \| sh`           |
| mise     | `mise use -g github:dooc-dev/dooc@latest`                                                         |
| Homebrew | `brew install dooc-dev/tap/dooc`                                                                  |
| npm      | `npm install -g @dooc-dev/dooc` (Node.js 22 or later)                                             |

The curl installer downloads the latest release, verifies its SHA-256 checksum and installs it at `~/.local/bin/dooc` without sudo. A failed download or checksum leaves the current executable untouched. Add `~/.local/bin` to your shell's `PATH` if needed. To install in another directory, set `DOOC_INSTALL_DIR`.

```sh
curl -fsSL https://github.com/dooc-dev/dooc/releases/latest/download/install.sh |
  DOOC_INSTALL_DIR="$HOME/bin" sh
```

The Homebrew formula is served from [dooc-dev/homebrew-tap](https://github.com/dooc-dev/homebrew-tap). Opening a Git repository URL requires system Git, including when using the standalone executable. Configured external formatters and linters require their own tools.

## Start a project

Run `dooc init` in the project folder to create `dooc.yaml`. Run the following commands from that folder.

| Task | Command |
| --- | --- |
| Open the project in the editor and reader | `dooc` |
| Open the project in the editor | `dooc editor run .` |
| Open the project in the reader | `dooc reader run .` |
| Publish HTML to `build/index.html` | `dooc reader embed` |
| Archive sources to `dist/bundle.zip` | `dooc reader embed --format zip` |

Open the URL printed in the terminal and [create your first page](dooc-docs/contents/md/quickstart.md).

## Update

| Installed with | Update with                                      |
| -------------- | ------------------------------------------------ |
| curl, npm `-g` | `dooc self update`                               |
| mise           | `mise upgrade github:dooc-dev/dooc`              |
| Homebrew       | `brew update && brew upgrade dooc`               |

For standalone installations, `dooc self update` verifies SHA-256 before replacing the executable, including custom paths and symlink targets. A failed download or checksum leaves the current installation untouched. Updating requires `sh`, `curl`, `tar`, and either `sha256sum` or `shasum`.

For global npm installations, the command runs `npm install -g @dooc-dev/dooc@latest`. Under mise or Homebrew it prints the package-manager command instead. Update source checkouts, local npm packages, and npx caches through their original installation method.

## Open the documentation

Open the handbook directly from the repository.

```sh
dooc reader run --repo https://github.com/dooc-dev/dooc.git
```

This uses system Git to clone the repository's default branch and opens its root `dooc.yaml` in a local read-only reader. It requires Git and a network connection on each launch; the documentation is not bundled in the npm package or standalone executable and may describe changes newer than your installed version.

Run it from any directory and keep the command running while you read. If the browser does not open automatically, open the printed URL. The clone lives in a temporary directory that is removed when the command exits.

Use `dooc editor run --repo https://github.com/dooc-dev/dooc.git` to keep an editable clone with Git history. Repeating the command reopens the saved clone, including offline, without fetching, pulling, or resetting it. To update its documents, use **Fetch** and **Pull** in the editor's Git tool, or run Git in the printed workspace directory. Commit pending changes before using **Pull**. `dooc self update` updates dooc itself; it does not update saved workspaces.

Other Git hosts and SSH URLs are supported. [Git repositories](dooc-docs/contents/md/cli.md#git-repositories)

`dooc self docs` downloads the handbook from GitHub `main` as a ZIP and opens a read-only reader on port `5179`. It extracts the files into `<os.tmpdir()>/dooc-docs-<random>/` and removes that directory on exit. This command requires a network connection and works without system Git.

## Share the result

[Publish and integrate](dooc-docs/contents/md/publishing.md) compares HTML snapshots, editable source and live connections. [Application hosting](dooc-docs/contents/md/runtimes.md) covers separate application hosting. Contributors should use [Development](dooc-docs/contents/md/development.md); the dooc package release process is in [Release](dooc-docs/contents/md/release.md).
