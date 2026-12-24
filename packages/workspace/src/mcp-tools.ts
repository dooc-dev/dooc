import { CHECK_KINDS, ERROR_KINDS } from "../../engine/src/compiler/check-types.js";
import { type Args, callMcpTool, type Tool } from "./mcp.js";

const str = { type: "string" } as const;
const num = { type: "integer", minimum: 0 } as const;
const bool = { type: "boolean" } as const;
const strings = { type: "array", items: str } as const;
const kinds = { type: "array", items: { ...str, enum: ERROR_KINDS } } as const;

const definitions: Record<string, Omit<Tool, "run">> = {
    skills: {
        description:
            "Discover project-authored workflows for applying dooc content as checklists, development conventions or other guidance. list returns skill metadata and file URIs; get returns one skill's metadata; read retrieves its instructions or supporting files. Use document tools to read the project information those instructions reference. Skill files are returned as content, never executed.",
        props: {
            action: { ...str, enum: ["list", "get", "read"] },
            uri: {
                ...str,
                description: "Exact skill:// URI from list; required for get and read.",
            },
        },
        required: ["action"],
    },
    export: {
        description:
            "Collect dooc.yaml and its source dependencies into dist/bundle.zip, without executing plugins or fetching remote data.",
        props: {},
        required: [],
    },
    build: {
        description:
            "Build HTML into build/index.html or a ZIP into dist/bundle.zip; a named manifest uses build/<name>/ and dist/<name>/. url_preview=embed captures remote embeds; HTML also supports network to preserve references. ZIP always includes files and captured URL content. Returns the artifact path, byte count, document count and warnings.",
        props: {
            format: { ...str, enum: ["html", "zip"] },
            url_preview: { ...str, enum: ["embed", "network"] },
            mode: { ...str, enum: ["static", "live"] },
            auth: { ...str, enum: ["external"] },
            download: {
                ...str,
                enum: ["easy", "normal", "block"],
                description:
                    "Reader HTML only: easy adds resource downloads; normal keeps browser defaults; block suppresses in-page saving, not browser policy (default: normal).",
            },
            source_url: {
                ...str,
                description:
                    "Public source directory URL for card copy links in HTML, relative to dooc.yaml.",
            },
            split: {
                ...bool,
                description:
                    "HTML only: emit separate pages, JS, CSS and resources; serve over HTTP(S).",
            },
            compress: {
                ...bool,
                description:
                    "HTML only: optimize previews with FFmpeg (lossy JPEG/WebP/video); implies split. Original source downloads are preserved.",
            },
            max_file_size: {
                ...str,
                description:
                    "Maximum bytes per output file, e.g. 25MiB; implies split. No limit by default.",
            },
            max_build_size: {
                ...str,
                description:
                    "Maximum total output bytes, e.g. 100MiB; implies split. No limit by default.",
            },
            warnings_as_errors: {
                ...bool,
                description: "Fail when requested compression is unsupported or unavailable.",
            },
        },
        required: ["format"],
    },
    list_files: {
        description:
            "List bundle files, sizes, layout and document mappings. Save revision for update_files.",
        props: {},
    },
    read_file: {
        description:
            "Read a local UTF-8 bundle file, including dooc.yaml, translations and theme variants. Save content as the base for write_file.",
        props: { file: str },
        required: ["file"],
    },
    write_file: {
        description:
            "Create or update a local UTF-8 bundle file. base must equal the content from read_file, or null to create a new file. Conflicting edits are never overwritten.",
        props: { file: str, content: str, base: { type: ["string", "null"] } },
        required: ["file", "content", "base"],
    },
    upload_file: {
        description:
            "Import a binary or text file from base64 data into a chosen directory, the registered upload directory, or the project root. Identical destination files are reused and name collisions are preserved. Maximum 64 MiB.",
        props: {
            name: str,
            directory: str,
            data: { ...str, description: "Canonical base64 file bytes" },
        },
        required: ["name", "data"],
    },
    update_files: {
        description:
            "Rename a file (file, name), move files/folders (paths, directory), register an upload directory (action directory), change automatic layout (enabled), or restructure by extension. Updates document references and variants. Requires revision from list_files.",
        props: {
            action: { ...str, enum: ["rename", "move", "layout", "directory", "restructure"] },
            revision: str,
            file: str,
            name: str,
            paths: strings,
            directory: str,
            enabled: bool,
        },
        required: ["action", "revision"],
    },
    list_resources: {
        description:
            "List Library references (URLs and URL previews) and Format collections (files and codeblocks grouped by extension, including terms and records), with source files and line numbers. Codeblock collection follows system.format.<extension>.codeblock.",
        props: {},
    },
    list_fonts: {
        description:
            "List registered project fonts. Editor and reader font selection remains a browser display preference.",
        props: {},
    },
    add_font: {
        description:
            "Copy a local TTF, OTF, WOFF or WOFF2 font into .dooc/fonts. Existing names are never overwritten.",
        props: { path: { ...str, description: "Local source font path" } },
        required: ["path"],
    },
    delete_font: {
        description: "Remove a registered project font by the name returned by list_fonts.",
        props: { name: str },
        required: ["name"],
    },
    git: {
        description:
            "Git workflow in the repository containing this bundle. Read first; every other action except branches requires that state's version. diff/stage/unstage use path; commit uses message; branch creates and switches to branch; switch accepts stash=true to save dirty work in the single stash slot. Use the origin capabilities returned by read. Pull request actions work only with a provider supplied by the host. createPr needs title/body/base/draft; mergePr needs number/method/revision, where revision is JSON.stringify of the PR returned by read. prFiles takes number, headCommit, base and baseCommit from that PR, and accepts page. Read again after each action.",
        props: {
            action: {
                ...str,
                enum: [
                    "read",
                    "branches",
                    "diff",
                    "stage",
                    "unstage",
                    "commit",
                    "branch",
                    "switch",
                    "stash",
                    "restoreStash",
                    "fetch",
                    "pull",
                    "push",
                    "createPr",
                    "prFiles",
                    "mergePr",
                ],
            },
            version: str,
            path: str,
            headCommit: str,
            baseCommit: str,
            page: { ...num, minimum: 1 },
            side: {
                ...str,
                enum: ["staged", "unstaged"],
                description: "Limit a diff to one side of the index. Omit for both.",
            },
            includePullRequests: {
                ...bool,
                description:
                    "Set to false to read local status without contacting a pull request provider.",
            },
            openPullRequestsOnly: {
                ...bool,
                description: "Limit the pull request list to open requests.",
            },
            message: str,
            branch: str,
            stash: bool,
            title: str,
            body: str,
            base: str,
            draft: bool,
            number: { ...num, minimum: 1 },
            revision: str,
            method: { ...str, enum: ["merge", "squash", "rebase"] },
        },
        required: ["action"],
    },
    history: {
        description:
            "Edit history as workspace snapshots. list (default) returns snapshots newest first from both stores: source=git (commits, co-authors from Co-authored-by trailers) and source=dooc (copies under .dooc/snapshots); user keeps only snapshots that person or agent authored or co-authored. snapshot records the current files with message, credited to user (e.g. the agent's name).",
        props: {
            action: { ...str, enum: ["list", "snapshot"] },
            source: { ...str, enum: ["git", "dooc"] },
            user: { ...str, description: "Author name, case-insensitive" },
            message: str,
        },
    },
    list_docs: {
        description:
            "The doc tree (in manifest display order) and figures. Each doc has id / file / title / parent / depth.",
        props: {},
    },
    search_docs: {
        description:
            "Find docs by case-insensitive substring match on id / title / body. Includes a snippet around each match.",
        props: { query: { ...str, description: "Search query" } },
        required: ["query"],
    },
    read_doc: {
        description:
            "A doc's raw md and its validation errors. Figure links use file paths; list_docs maps each file to its read_figure name.",
        props: { id: { ...str, description: "doc id" } },
        required: ["id"],
    },
    read_figure: {
        description:
            "A figure's markup (SVG / HTML / DXF geometry; images, video and PDF embedded as data URIs).",
        props: { name: { ...str, description: "Figure name (without extension)" } },
        required: ["name"],
    },
    check: {
        description:
            "Check rendering, translations and theme variants. Returns the CLI CheckReport plus the legacy errors list.",
        props: {
            only: { type: "array", items: { ...str, enum: CHECK_KINDS } },
            error: { ...kinds, description: "Kinds counted as errors." },
            warn: { ...kinds, description: "Kinds reported without failing, such as reference." },
            ignore: { ...kinds, description: "Kinds left out of the report." },
            allow_shared_svg: bool,
            warnings_as_errors: bool,
        },
    },
    add_doc: {
        description:
            "Create a new doc using the file layout, appended as the last child of parent in the manifest.",
        props: {
            id: { ...str, description: "New id (lowercase alphanumerics and hyphens)" },
            title: { ...str, description: "Title" },
            parent: { ...str, description: "Parent doc id (omit = top level)" },
        },
        required: ["id", "title"],
    },
    write_doc: {
        description:
            "Overwrite the entire raw text of an existing doc. Titles live in dooc.yaml. Returns the validation errors after writing.",
        props: {
            id: { ...str, description: "doc id" },
            content: { ...str, description: "Full md text" },
        },
        required: ["id", "content"],
    },
    move_doc: {
        description: "Move a doc (with its children) to position index under parent.",
        props: {
            id: { ...str, description: "doc id" },
            parent: { ...str, description: "New parent (omit = top level)" },
            index: { ...num, description: "Position among siblings (omit = last)" },
        },
        required: ["id"],
    },
    rename_doc: {
        description: "Change a doc id (the file name / manifest / file links in all docs follow).",
        props: {
            id: { ...str, description: "Current id" },
            new_id: { ...str, description: "New id" },
        },
        required: ["id", "new_id"],
    },
    delete_doc: {
        description:
            "Delete a doc. Docs with children cannot be deleted. Requires force if other docs reference it via file links.",
        props: {
            id: { ...str, description: "doc id" },
            force: { ...bool, description: "Delete even if referenced" },
        },
        required: ["id"],
    },
    add_figure: {
        description:
            "Add a figure to figures/ (svg / drawio.svg / html / png / webp / jpg / gif / mp4 / webm / pdf / dxf). Give either path (a local file) or text (svg / html / dxf source). If the name is taken, -2 etc. is appended.",
        props: {
            file: {
                ...str,
                description:
                    "Figure file name (e.g. overview.svg; the extension determines the kind)",
            },
            path: { ...str, description: "Absolute path of the local file to copy from" },
            text: { ...str, description: "svg / html source" },
        },
        required: ["file"],
    },
    delete_figure: {
        description: "Delete a figure. Requires force if a doc references it.",
        props: {
            name: { ...str, description: "Figure name (without extension)" },
            force: { ...bool, description: "Delete even if referenced" },
        },
        required: ["name"],
    },
};
const readTools = new Set([
    "skills",
    "list_docs",
    "search_docs",
    "read_doc",
    "read_figure",
    "list_files",
    "read_file",
    "list_resources",
    "list_fonts",
    "check",
]);
const nodeTools = new Set(["build", "git", "history", "add_font"]);

export const isReadOnlyMcpTool = (name: string): boolean => readTools.has(name);

export function* mcpToolDefinitions(
    readOnly: boolean,
    browser: boolean,
): Generator<[string, Omit<Tool, "run">]> {
    for (const [name, tool] of Object.entries(definitions)) {
        if ((readOnly && !isReadOnlyMcpTool(name)) || (browser && nodeTools.has(name))) continue;
        if (browser && name === "add_figure") {
            const { path: _path, ...props } = tool.props;
            yield [
                name,
                {
                    ...tool,
                    props,
                    required: ["file", "text"],
                    description:
                        "Add a figure from SVG, HTML or DXF source text. Existing files are preserved with a unique name.",
                },
            ];
        } else {
            yield [name, tool];
        }
    }
}

export const createMcpTools = (
    execute: (name: string, args: Args) => unknown,
    readOnly = false,
    browser = false,
): Record<string, Tool> =>
    Object.fromEntries(
        Array.from(mcpToolDefinitions(readOnly, browser), ([name, tool]) => [
            name,
            { ...tool, run: (args: Args) => execute(name, args) },
        ]),
    );

export const callBrowserMcpTool = (
    operations: Record<string, (args: Args) => unknown>,
    input: Args,
    readOnly: boolean,
): unknown => {
    const tools = createMcpTools((name, args) => operations[name]?.(args), readOnly, true);
    return callMcpTool(tools, input.name, input.args);
};
