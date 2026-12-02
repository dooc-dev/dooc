import { execFile } from "node:child_process";
import {
    existsSync,
    lstatSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { exportEntries } from "../../engine/src/compiler/export.js";
import { withIgnoredFilesCache } from "../../engine/src/compiler/ignored-files.js";
import { projectRoot } from "../../engine/src/compiler/manifest.js";
import { isManifestFile, MANIFEST_FILE } from "../../engine/src/core/content-metadata.js";
import { diffHtml, diffText, diffView } from "../../frontend/src/document-diff-report.js";
import { outputFile, writeBuildOutput } from "./build-output.js";
import { documentComparison } from "./document-diff-sources.js";
import { git } from "./git.js";
import { gitHeadFile } from "./workspace.js";

const usage = `usage: dooc diff [<to> | <from> <to>] [options]

  dooc diff                         committed HEAD to saved working files
  dooc diff latest                  preceding document version to latest
  dooc diff latest~2 latest         compare two document versions in order
  dooc diff git:main git:feature    compare two Git commits

Selectors: current, latest, latest~N, X.Y.Z, git:<ref>.
One historical selector shows the change introduced by that version or commit.
Outside Git, the default compares the latest retained snapshot with saved files.

  --project <path>              project folder or manifest (default: ./dooc.yaml)
  --format text|json|html|pdf   output format (default: text)
  --view only|all               HTML/PDF document view (default: only)
  --out <file>                  output path (text/JSON default to stdout;
                                HTML/PDF default to build/diff.html or diff.pdf)
  --exit-code                   exit 1 for changes, 0 for no changes, 2 for errors
  --help, -h                    show this help

PDF requires installed Chrome or Chromium. Set DOOC_CHROMIUM to its executable.`;

const pdf = async (html: string): Promise<Buffer> => {
    const temporary = mkdtempSync(join(tmpdir(), "dooc-diff-pdf-"));
    try {
        const input = join(temporary, "review.html");
        const output = join(temporary, "review.pdf");
        writeFileSync(input, html);
        const commands = process.env.DOOC_CHROMIUM
            ? [process.env.DOOC_CHROMIUM]
            : [
                  "chromium",
                  "google-chrome",
                  "chromium-browser",
                  ...(process.platform === "darwin"
                      ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
                      : []),
                  ...(process.platform === "win32" ? ["chrome.exe"] : []),
              ];
        for (const command of commands) {
            try {
                await promisify(execFile)(
                    command,
                    [
                        "--headless",
                        "--disable-background-networking",
                        "--disable-extensions",
                        "--no-first-run",
                        `--user-data-dir=${join(temporary, "profile")}`,
                        "--no-pdf-header-footer",
                        `--print-to-pdf=${output}`,
                        pathToFileURL(input).href,
                    ],
                    { timeout: 60_000, windowsHide: true },
                );
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
                throw new Error(
                    `Chromium PDF export failed: ${error instanceof Error ? error.message : error}`,
                );
            }
            const data = readFileSync(output);
            if (
                !data.subarray(0, 5).equals(Buffer.from("%PDF-")) ||
                !data.subarray(-32).includes("%%EOF")
            )
                throw new Error("Chromium did not produce a complete PDF");
            return data;
        }
        throw new Error(
            "PDF export requires Chrome or Chromium. Set DOOC_CHROMIUM to its executable.",
        );
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
};

const canonical = (path: string): string => {
    let parent = path;
    while (!lstatSync(parent, { throwIfNoEntry: false })) parent = dirname(parent);
    return resolve(realpathSync(parent), relative(parent, path));
};
const inside = (root: string, path: string): boolean => {
    const rel = relative(root, path);
    return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

const checkDestination = async (
    root: string,
    path: string,
    comparison: Awaited<ReturnType<typeof documentComparison>>,
) => {
    const physical = canonical(path);
    const reject = () => {
        throw new Error(`Cannot overwrite a source or metadata path: ${path}`);
    };
    for (const name of [path, physical])
        if (
            isManifestFile(basename(name)) ||
            name.split(sep).some((part) => [".git", ".dooc"].includes(part.toLowerCase()))
        )
            reject();
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (info && !info.isFile()) reject();
    if (gitHeadFile(root)) {
        const metadata = await git(root, [
            "rev-parse",
            "--path-format=absolute",
            "--git-dir",
            "--git-common-dir",
        ]);
        if (
            metadata
                .trimEnd()
                .split("\n")
                .some((dir) => inside(realpathSync(dir), physical))
        )
            reject();
    }
    if (!inside(realpathSync(root), physical)) return;
    const sources = new Set([...comparison.before.files.keys(), ...comparison.after.files.keys()]);
    if (
        info &&
        comparison.report.from.revision !== "current" &&
        comparison.report.to.revision !== "current"
    ) {
        for (const entry of withIgnoredFilesCache(() => exportEntries(root)))
            sources.add(entry.name);
    }
    for (const source of sources) {
        const original = resolve(root, source);
        if (original === path || (existsSync(original) && realpathSync(original) === physical))
            reject();
    }
};

export const diffCommand = async (args: string[]): Promise<number> => {
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
            help: { type: "boolean", short: "h" },
            project: { type: "string" },
            format: { type: "string", default: "text" },
            view: { type: "string" },
            out: { type: "string" },
            "exit-code": { type: "boolean" },
        },
    });
    if (values.help) {
        console.log(usage);
        return 0;
    }
    if (positionals.length > 2)
        throw new Error("Expected at most two selectors. See dooc diff --help.");
    const format = values.format ?? "text";
    if (!["text", "json", "html", "pdf"].includes(format))
        throw new Error("Expected --format text, json, html or pdf");
    const view = diffView(values.view);
    if (values.view && format !== "html" && format !== "pdf")
        throw new Error("--view requires --format html or pdf");
    if (values.out === "" || values.project === "") throw new Error("Expected a non-empty path");
    let project = values.project ?? MANIFEST_FILE;
    if (/^file:/i.test(project)) {
        const url = new URL(project);
        if (url.username || url.password || url.search || url.hash)
            throw new Error("Invalid local project URL");
        project = fileURLToPath(url);
    }
    const root = projectRoot(
        statSync(project, { throwIfNoEntry: false })?.isDirectory()
            ? join(project, MANIFEST_FILE)
            : project,
    );
    const output = values.out
        ? resolve(values.out)
        : format === "html" || format === "pdf"
          ? join(dirname(outputFile(root, "html")), `diff.${format}`)
          : undefined;
    const comparison = await documentComparison(root, positionals);
    const { report, before, after } = comparison;
    if (output) await checkDestination(root, output, comparison);
    let data: string | Buffer;
    if (format === "text")
        data = diffText(
            report,
            !output &&
                !!process.stdout.isTTY &&
                process.env.NO_COLOR === undefined &&
                process.env.TERM !== "dumb",
        );
    else if (format === "json") data = `${JSON.stringify(report, null, 2)}\n`;
    else {
        const html = diffHtml(report, before, after, view);
        data = format === "pdf" ? await pdf(html) : html;
    }
    if (output) {
        writeBuildOutput(output, { data });
        console.error(`${output} (${Buffer.byteLength(data)} bytes)`);
    } else process.stdout.write(data);
    return values["exit-code"] && report.changes.length ? 1 : 0;
};
