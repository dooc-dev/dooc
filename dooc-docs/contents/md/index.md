# dooc

### Any writer can choose the tools and file formats that fit their work. Link to each source where you need it. That one rule lets any reader use the same files with their own tools, wherever dooc runs.

![Use your own editor and any file format. dooc.yaml references the files. Run dooc in a browser or on a server, including your own. People, AI and systems can read and write the same files.](contents/svg/concept.drawio.svg)

## Getting Started

### On macOS or Linux with glibc, install dooc once with curl.

```sh
curl -fsSL https://github.com/dooc-dev/dooc/releases/latest/download/install.sh | sh
```

[Other installation methods](contents/md/install.md#install)

### In your project folder, run these commands to create `./dooc.yaml` and start the editor.

```sh
dooc init
dooc editor
```

### Open the **Editor** URL printed in the terminal (default `http://localhost:3000/client/`). To reopen the workspace later, run `dooc editor` from the same folder.
