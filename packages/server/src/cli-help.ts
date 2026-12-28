const value = (argument: string, description: string) => ({
    type: "string" as const,
    argument,
    description,
});
const flag = (description: string) => ({ type: "boolean" as const, description });
export const helpOptions = { help: { ...flag("Show command help"), short: "h" } };

const only = {
    ...value("<components>", "Select client, server, mcp or web-mcp"),
    multiple: true as const,
};
const port = value("<port>", "Listen on this port (default 3000)");
const tls = {
    "tls-cert": value("<pem>", "HTTPS certificate, used with --tls-key"),
    "tls-key": value("<pem>", "HTTPS private key, used with --tls-cert"),
};
const viewers = value("standard|minimum", "Include the standard viewers or just Markdown");
const shared = value("<branch>", "Record shared editor snapshots on this branch");
const launchSource = {
    repo: value("<git-url>", "Open a workspace inside a Git clone"),
    port,
};
const buildOutput = {
    out: value("<file|directory>", "Write the application here (a directory with --split)"),
    split: flag("Write a static site with separate assets for CDN hosting"),
};
const remoteWorkspace = { "workspace-url": value("<url>", "Connect to a remote file workspace") };
const presence = { "collab-url": value("<url>", "Prefill the editor presence connection") };
const publication = {
    versions: value("<selection>", "Select published versions (default latest)"),
};
const browserOptions = {
    "relay-url": value("<origin>", "Connect browser MCP tools to this relay"),
    viewers,
};
const serviceOptions = {
    "mcp-transport": value("stdio|http", "Set the native MCP transport (alone, selects only MCP)"),
    "mcp-port": value("<port>", "Serve native HTTP MCP on this separate port alongside the app"),
    "client-origin": value("<origin>", "Allow this browser origin on the file service"),
    "reader-plugins": value("<module>", "Load plugins for the file service and native MCP"),
};

export const applicationOptions = {
    ...launchSource,
    ...buildOutput,
    ...remoteWorkspace,
    ...presence,
    ...publication,
    shared,
    only,
    ...browserOptions,
    ...serviceOptions,
    ...tls,
    ...helpOptions,
};
export const applicationFlags = (product: "editor" | "reader", build: boolean) => ({
    ...(build
        ? {
              ...buildOutput,
              only: { ...only, description: "Select client or web-mcp for the HTML application" },
          }
        : { ...launchSource, ...serviceOptions, only, ...tls }),
    ...browserOptions,
    ...remoteWorkspace,
    ...(product === "editor" ? presence : publication),
    ...(!build && product === "editor" ? { shared } : {}),
    ...helpOptions,
});

/** Options with the same meaning for both applications when `dooc` starts them together. */
export const sharedLaunchOptions = {
    repo: launchSource.repo,
    port: value("<port>", "Editor port; the reader uses the next one (default 3000)"),
    "reader-plugins": serviceOptions["reader-plugins"],
    viewers,
    ...remoteWorkspace,
    ...tls,
    ...helpOptions,
};

export function checkOptionScope(values: object, options: object, command: string) {
    for (const name of Object.keys(values))
        if (!Object.hasOwn(options, name))
            throw new Error(`Unknown option '--${name}' for ${command}`);
}

const preview = value("network|embed", "Keep URL references or capture embedded content");
export const zipOptions = {
    "url-preview": preview,
    "reader-plugins": value("<module>", "Load trusted build plugins for embedded content"),
    ...helpOptions,
};
export const buildOptions = {
    mode: value("static|live", "Embed a snapshot or use the hosting page's live plugin transport"),
    "url-preview": preview,
    "source-url": value("<url>", "Base URL for links to source files"),
    download: value("easy|normal|block", "Choose in-page download controls (default normal)"),
    "reader-plugins": value("<module>", "Load trusted build plugins"),
    viewers,
    split: flag("Write separate pages, scripts, styles and resources"),
    compress: flag("Optimize previews with FFmpeg and write split output"),
    "max-file-size": value("<size>", "Limit each output file, e.g. 25MiB (implies --split)"),
    "max-build-size": value("<size>", "Limit total output, e.g. 100MiB (implies --split)"),
    "warnings-as-errors": flag("Fail on compression warnings"),
    ...helpOptions,
};
export const embedOptions = {
    format: value("html|zip", "Publish document HTML (default) or archive workspace sources"),
    ...buildOptions,
};
export const checkOptions = {
    only: {
        ...value("<checks>", "Select render, languages or themes (comma-separated or repeatable)"),
        multiple: true as const,
    },
    error: { ...value("<kinds>", "Count these kinds as errors"), multiple: true as const },
    warn: {
        ...value("<kinds>", "Report these kinds without failing"),
        multiple: true as const,
    },
    ignore: { ...value("<kinds>", "Leave these kinds out"), multiple: true as const },
    "allow-shared-svg": flag("Allow identical SVGs across themes"),
    "warnings-as-errors": flag("Fail on warnings as well as errors"),
    ...helpOptions,
};
export const diffOptions = {
    project: value("<path>", "Workspace folder or manifest (default ./dooc.yaml)"),
    format: value("text|json|html|pdf", "Choose the output format (default text)"),
    view: value("only|all", "Show changes only or the full document in HTML and PDF"),
    out: value("<file>", "Write to this file (text and JSON default to stdout)"),
    "exit-code": flag("Exit with 1 for changes, 0 for no changes and 2 for errors"),
    ...helpOptions,
};
export const collabOptions = {
    host: value("<address>", "Listen on this address (default 127.0.0.1)"),
    port: value("<port>", "Listen on this port (default 3001)"),
    "client-origin": {
        ...value("<origin>", "Allow an editor origin (repeatable, default http://localhost:3000)"),
        multiple: true as const,
    },
    ...helpOptions,
};
export const relayOptions = {
    stdio: flag("Start an on-demand loopback relay for a Desktop MCP host"),
    "public-url": value("<origin>", "Public relay origin for HTTP hosting"),
    "client-origin": value("<origin>", "Browser origin allowed to connect to the hosted relay"),
    host: value("<address>", "Listen on this address (default 127.0.0.1)"),
    port,
    ...tls,
    ...helpOptions,
};

interface HelpOption {
    argument?: string;
    short?: string;
    description: string;
}
interface Command {
    name: string;
    args?: string;
    description: string;
    options?: Record<string, HelpOption>;
    children?: Command[];
    notes?: string;
}

const embed: Command = {
    name: "embed",
    args: "[dooc.yaml] [out-dir]",
    description: "Export a document as HTML or a source ZIP",
    options: embedOptions,
    notes: `HTML defaults to build/index.html. Use --split for a site to serve over HTTP(S).
Use --format zip to write dist/bundle.zip. ZIP accepts --url-preview and --reader-plugins with embedded previews.
A named manifest uses its own subdirectory under build/ or dist/.`,
};

const application = (product: "editor" | "reader"): Command => ({
    name: product,
    description:
        product === "editor"
            ? "Build or run the editor application"
            : "Build or run the reader, or export a document",
    children: [
        {
            name: "build",
            description: `Build the ${product} as portable HTML or a static site`,
            options: applicationFlags(product, true),
            notes: `Open the default ./dooc-${product}.html directly, or use --split to serve ./dooc-${product}/ over HTTP(S).
With --split, --out selects the directory for index.html and dooc-assets/. Choose a fresh entry point for either layout.`,
        },
        ...(product === "reader" ? [embed] : []),
        {
            name: "run",
            args: "[folder|manifest]",
            description: `Start the ${product} with an optional workspace`,
            options: applicationFlags(product, false),
            notes: `With no source, choose a workspace in the app. Pass . to open the current folder.
The app opens at /. A local path connects it to the folder via WebSocket at the same origin root.
For terminal MCP, use --mcp-port <port> alongside the app or run --only mcp separately.
${product === "editor" ? "The editor enables in-tab tools by default for individual workspaces." : "Use --only web-mcp to enable read-only in-tab tools."}`,
        },
    ],
});

const root: Command = {
    name: "dooc",
    args: "[<command>|folder|manifest]",
    description: "Workspace and document tools",
    options: {
        ...sharedLaunchOptions,
        version: { ...flag("Print the installed version"), short: "v" },
    },
    notes: `With no command, start the editor and reader together. The source defaults to the current folder. A folder without a manifest gets a new dooc.yaml. Running the same command again shows the addresses already in use.
Use dooc editor run or dooc reader run for one application and its own options.`,
    children: [
        application("editor"),
        application("reader"),
        {
            name: "editor-collab-server",
            description: "Relay live editor presence over WebSocket",
            options: collabOptions,
            notes: `Set DOOC_EDITOR_COLLAB_TOKEN in the server environment. Editors connect to
/presence or /presence/<project> with a token and display name. Use --client-origin null
for a local HTML file. HTTPS editors connect through a secure WebSocket proxy.`,
        },
        {
            name: "init",
            args: "[path]",
            description: "Create a workspace manifest",
            notes: "Pass a directory, dooc.yaml or a named manifest. The default is ./dooc.yaml.",
        },
        {
            name: "check",
            args: "[dooc.yaml]",
            description: "Check a workspace and print a JSON report",
            options: checkOptions,
            notes: `dooc.yaml example:
  system:
    default_lang: jpn
    languages: [jpn, eng]
    themes: [light, dark]
  document: {}

Checks:
  The manifest is always checked. The default also checks render, languages and themes.
  The manifest supplies the expected languages and themes.

Kinds:
  manifest   dooc.yaml or the document layout is invalid; always an error
  schema     a record breaks its schema, or the schema or an embed's fields are invalid
  syntax     a file or block cannot be read or parsed
  reference  a page, heading, file or record that the content points to is missing
  language   translation and language findings
  theme      theme variant findings
  --error, --warn and --ignore take comma-separated kinds and can be repeated.
  For unfinished drafts, use --warn reference.

Report:
  stdout contains one JSON report with schemaVersion=1, checks, diagnostics, summary and exitCode.
  Diagnostics include stable codes, relative paths and one-based lines where available.
  Exit 0 means success. Exit 1 means errors, or warnings with --warnings-as-errors. Exit 2 means the command could not run.`,
        },
        {
            name: "diff",
            args: "[<to> | <from> <to>]",
            description: "Compare saved files, document versions or Git revisions",
            options: diffOptions,
            notes: `Selectors include current, latest, latest~N, X.Y.Z and git:<ref>.
One historical selector shows the change introduced by that version or commit.
HTML and PDF default to build/diff.html and build/diff.pdf.
PDF expands every comparison and reference list in the selected view.
Set DOOC_CHROMIUM to the Chrome or Chromium executable if needed.`,
        },
        {
            name: "mcp",
            args: "[folder|manifest]",
            description: "Serve a workspace and dooc's skills to an MCP client over stdio",
            notes: `The default is the current folder. A folder without a manifest works too; the first added document creates dooc.yaml.
A project skill in system.skills replaces the bundled skill with the same name.
When Codex connects, dooc adds $dooc and $dooc-* under ~/.codex/skills/dooc-mcp.
Set DOOC_CODEX_SKILLS=0 on the MCP server to skip registration.
For read-only access, run dooc reader run --mcp-transport stdio.`,
        },
        {
            name: "relay",
            description: "Connect a browser workspace to an MCP host",
            options: relayOptions,
            notes: `HTTP hosting requires --public-url, --client-origin and a DOOC_MCP_RELAY_SECRET
of at least 32 characters. Desktop integrations use --stdio on its own.`,
        },
        {
            name: "plugin",
            description: "Manage workspace plugins",
            children: [
                {
                    name: "pack",
                    args: "<built-dir> [zip]",
                    description: "Package a built plugin as a ZIP",
                    notes: "The default output is <built-dir>.zip. Bundle dependencies and include package.json.",
                },
                {
                    name: "add",
                    args: "<zip> [dooc.yaml] [port]",
                    description: "Install a plugin and print its login links",
                    notes: "The default login port is 5179. Keep the editor running while signing in.",
                },
                {
                    name: "login",
                    args: "<id> [dooc.yaml] [port]",
                    description: "Open a local login flow for an installed plugin",
                },
                {
                    name: "remove",
                    args: "<zip> [dooc.yaml]",
                    description: "Remove the installed ZIP and its workspace approval",
                },
            ],
        },
        {
            name: "font",
            description: "Manage project fonts",
            children: [
                {
                    name: "add",
                    args: "<file> [dooc.yaml]",
                    description: "Register a TTF, OTF, WOFF or WOFF2 font",
                },
                {
                    name: "list",
                    args: "[dooc.yaml]",
                    description: "List registered file names as JSON",
                },
                {
                    name: "remove",
                    args: "<name> [dooc.yaml]",
                    description: "Remove a registered font by file name",
                },
            ],
        },
        {
            name: "self",
            description: "Manage the dooc installation",
            children: [
                {
                    name: "update",
                    description: "Update the installed dooc release",
                    notes: "Homebrew and mise installations update through their package manager.",
                },
                {
                    name: "docs",
                    description:
                        "Download documentation from GitHub and open the local read-only reader",
                    notes: "This command requires a network connection. The reader uses port 5179 and removes its temporary workspace on exit.",
                },
            ],
        },
        {
            name: "help",
            args: "[command] [subcommand]",
            description: "Show help for a command or subcommand",
        },
    ],
};

function wrap(text: string, firstPrefix: string, width: number): string[] {
    const lines: string[] = [];
    const indent = " ".repeat(firstPrefix.length);
    let line = firstPrefix;
    for (const word of text.split(" ")) {
        if (line.length > indent.length && line.length + word.length + 1 > width) {
            lines.push(line);
            line = indent;
        }
        line += (line.length > indent.length ? " " : "") + word;
    }
    lines.push(line);
    return lines;
}

export function commandHelp(path: readonly string[] = [], launcher = false): string {
    if (path.length === 1 && (path[0] === "build" || path[0] === "zip"))
        return commandHelp(["reader", "embed"]);
    let command = root;
    for (const name of path) {
        const child = command.children?.find((candidate) => candidate.name === name);
        if (!child) throw new Error(`Unknown help topic: dooc ${path.join(" ")}`);
        command = child;
    }
    const program = launcher ? "node start.mjs" : ["dooc", ...path].join(" ");
    const signature = (cmd: Command) => [cmd.name, cmd.args].filter(Boolean).join(" ");
    const rows: ({ label: string; description: string } | undefined)[] = [];
    const addOptions = (cmd: Command, indent: string, focused: boolean) => {
        for (const [name, option] of Object.entries({ ...cmd.options, ...helpOptions })) {
            if (name === "help" && !focused) continue;
            const arg = "argument" in option ? ` ${option.argument}` : "";
            const short = option.short ? `, -${option.short}` : "";
            rows.push({
                label: `${indent}--${name}${arg}${short}`,
                description: option.description,
            });
        }
    };
    const addCommand = (cmd: Command, indent: string, gap: boolean) => {
        if (gap) rows.push(undefined);
        rows.push({ label: indent + signature(cmd), description: cmd.description });
        addOptions(cmd, `${indent}  `, false);
        for (const child of cmd.children ?? [])
            addCommand(child, `${indent}  `, !!cmd.options || !!child.options);
    };
    addOptions(command, "  ", true);
    if (!launcher)
        for (const [index, child] of (command.children ?? []).entries())
            addCommand(
                child,
                command === root ? "" : "  ",
                command === root || index === 0 || !!child.options,
            );

    const width = Math.max(44, Math.min(process.stdout.columns || 88, 100));
    const column = Math.min(
        Math.max(...rows.map((row) => row?.label.length ?? 0)) + 2,
        Math.floor(width / 2),
    );
    const args = command.args ?? (command.children?.length ? "<subcommand>" : undefined);
    const lines = wrap([program, args, "[options]"].filter(Boolean).join(" "), "usage: ", width);
    if (command !== root)
        lines.push(
            "",
            ...wrap(
                launcher ? "Open the app or serve the supplied workspace." : command.description,
                "",
                width,
            ),
        );
    for (const row of rows) {
        if (!row) {
            lines.push("");
            continue;
        }
        const fits = row.label.length + 2 <= column;
        if (!fits) lines.push(row.label);
        lines.push(...wrap(row.description, (fits ? row.label : "").padEnd(column), width));
    }
    if (launcher)
        lines.push(
            "",
            ...wrap("With no source, the app starts with its workspace unselected.", "", width),
        );
    else if (command.notes) {
        lines.push("");
        for (const line of command.notes.split("\n")) {
            const indent = line.slice(0, line.length - line.trimStart().length);
            lines.push(...wrap(line.trimStart(), indent, width));
        }
    }
    return lines.join("\n");
}
