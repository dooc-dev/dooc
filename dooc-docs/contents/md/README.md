# dooc

Use `dooc.yaml` to organize text, diagrams, data, and code into one document.

![dooc.yaml links files from any editor so people, AI, and systems can use them in a browser or on a server.](dooc-docs/contents/svg/concept.drawio.svg)

## Install

```sh
npm install -g @dooc-dev/dooc
```

npm requires Node.js 22 or later. [Install with curl, mise, or Homebrew](dooc-docs/contents/md/install.md#install)

## Start a project

```sh
mkdir my-docs && cd my-docs
dooc init
dooc editor run .
```

Open the URL printed in the terminal.

![The dooc editor in dark mode showing the document tree, the Getting Started guide, and its Markdown source](dooc-docs/contents/png/editor.png)

## Hosting

| App | Run from the project folder | Build for static hosting |
| --- | --- | --- |
| Editor | `dooc editor run .` | `dooc editor build --split --out ./build` |
| Read-only reader | `dooc reader run .` | `dooc reader build --split --out ./build` |

Serve the contents of `build/` from your web server. [Hosting and reverse proxy setup](dooc-docs/contents/md/runtimes.md)

[Documentation](https://docs.dooc.dev) · [Handbook source](dooc-docs/contents/md/index.md) · [MIT license](dooc-docs/contents/txt/LICENSE.txt)
