import { visit } from "unist-util-visit";
import { Document, isSeq, parseDocument } from "yaml";
import { selectRows } from "../core/compute.js";
import {
    type DocNode,
    flattenTree,
    isContentPage,
    isManifestFile,
    type ParsedManifest,
    pageUrlKind,
    serializeManifest,
} from "../core/content-metadata.js";
import { applySourceEdits, type SourceEdit } from "../core/edits.js";
import {
    defaultFilePath,
    docFile,
    docIconFile,
    type FileLayout,
    fileExtension,
    isDependencyDirectory,
    isDocumentFileName,
    isIgnoreFile,
    localFile,
    MAX_FILE_UPLOAD_BYTES,
    manifestDirectory,
    parseFileLayout,
} from "../core/files.js";
import { formatReference } from "../core/format-collections.js";
import { formatViewerSource } from "../core/format-viewers.js";
import { fileFormat } from "../core/formats.js";
import { libraryReference, libraryUrl } from "../core/library-reference.js";
import { codeBlockAt, parseMdast } from "../core/markdown.js";
import { markupReferences } from "../core/markdown-html.js";
import { dependencyUrls } from "../core/markdown-resources.js";
import { documentRoutes } from "../core/routing.js";
import { termFileUrl } from "../core/term-reference.js";
import { isRemoteTextfile, parseFileReference } from "../core/textfile.js";
import { themeVariantFile } from "../core/theme-variants.js";
import { assetReferences } from "./asset-references.js";
import { fileSig } from "./file-cache.js";
import {
    createHash,
    dirname,
    existsSync,
    join,
    linkSync,
    mkdirSync,
    posix,
    randomUUID,
    readdirSync,
    readFileSync,
    realpathSync,
    rmdirSync,
    rmSync,
    statSync,
    unlinkSync,
    writeFileSync,
} from "./host.js";
import { assertNotIgnored, ignoredFiles, localIgnoreMatcher, withinRead } from "./ignored-files.js";
import { translationFile, translationFiles, translationLanguages } from "./locales.js";
import { manifestFile, parseManifestText, readManifest, sourceOrigin } from "./manifest.js";
import { isRemoteSourceFile } from "./remote-manifests.js";
import { rewriteSchemaFiles } from "./schema-file-references.js";
import { assertNotExecutable, readTextfile, textfilePath, writeTextfile } from "./textfile.js";
import { themeNames, themeVariants } from "./theme-variants.js";

// Project settings and translations have their own layout, outside file restructuring.
const reserved = new Set(["docs.config.mjs", "build", "dist", "locales"]);
export const managedFile = (file: string): boolean =>
    localFile(file) &&
    !file.split("/").some(isDependencyDirectory) &&
    !isManifestFile(file.split("/")[0] ?? "") &&
    !reserved.has(file.split("/")[0] ?? "");

export const projectFilePath = (root: string, file: string): string => {
    if (!managedFile(file)) throw new Error("Expected a relative project path");
    const path = textfilePath(root, file);
    if (path !== join(realpathSync(root), file)) throw new Error("Choose a path without symlinks");
    assertNotIgnored(root, file);
    return path;
};

const checkedDirectory = (root: string, directory: unknown): string => {
    if (directory === "." || directory === "") return "";
    if (typeof directory !== "string") throw new Error("Expected a relative project directory");
    const path = projectFilePath(root, directory);
    assertNotIgnored(root, `${directory}/`);
    if (existsSync(path) && !statSync(path).isDirectory()) throw new Error("Expected a directory");
    return directory;
};

export interface ProjectFile {
    path: string;
    size: number;
    extension: string;
}

const names = new Intl.Collator("en", { numeric: true });
function sortedPaths(paths: string[]): string[] {
    if (paths.length < 2) return paths;
    const parts = paths.map((path) => path.split("/"));
    // Rank each unique name under the host collator, including the empty
    // component of a directory completion.
    const ranks = new Map<string, number>();
    for (const row of parts) for (const name of row) ranks.set(name, 0);
    const ordered = [...ranks.keys()].sort(
        (a, b) => names.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0),
    );
    ordered.forEach((name, i) => {
        ranks.set(name, i);
    });
    return selectRows(
        "inventory",
        paths,
        parts.map((row) => row.map((name) => ranks.get(name))),
    );
}

export const completeFilePaths = (
    root: string,
    prefix: unknown,
    includeIgnoreFiles = false,
): string[] => {
    if (typeof prefix !== "string" || prefix.length > 4096) throw new Error("Invalid file prefix");
    const slash = prefix.lastIndexOf("/");
    const directory = prefix.slice(0, slash + 1);
    const check =
        includeIgnoreFiles && prefix.slice(slash + 1).startsWith(".") ? directory : prefix;
    if (check && !managedFile(check.replace(/\/$/, "")))
        throw new Error("Expected a relative project path");
    const path = directory ? textfilePath(root, directory) : root;
    if (!existsSync(path)) return [];
    const entries = readdirSync(path, { withFileTypes: true })
        .filter(
            (entry) =>
                !entry.isSymbolicLink() &&
                (entry.isFile() || entry.isDirectory()) &&
                (managedFile(directory + entry.name) ||
                    (includeIgnoreFiles &&
                        entry.isFile() &&
                        entry.name.startsWith(".") &&
                        isIgnoreFile(directory + entry.name))) &&
                (directory + entry.name).toLowerCase().startsWith(prefix.toLowerCase()),
        )
        .map((entry) => directory + entry.name + (entry.isDirectory() ? "/" : ""));
    const ignored = ignoredFiles(root, entries);
    return sortedPaths(entries.filter((file) => !ignored.has(file))).slice(0, 200);
};

// Keep time and size from the same observation. Only the public file
// descriptor leaves this read, and callers can reorder their own arrays.
const projectInventory = (root: string) =>
    withinRead(`files\0${root}\0${manifestFile(root)}`, () => walkProjectFiles(root));

export const projectFiles = (root: string): ProjectFile[] =>
    projectInventory(root).map(({ file }) => file);

const walkProjectFiles = (root: string) => {
    const paths: string[] = [];
    const ignored = localIgnoreMatcher(root);
    const walk = (directory: string) => {
        for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
            const path = directory ? `${directory}/${entry.name}` : entry.name;
            if (!managedFile(path) || entry.isSymbolicLink()) continue;
            if (entry.isDirectory()) {
                if (!ignored?.(`${path}/`)) walk(path);
            } else if (entry.isFile() && !ignored?.(path)) paths.push(path);
        }
    };
    walk("");
    const excluded = ignored ? undefined : ignoredFiles(root, paths);
    // The walk skips symbolic links, so every listed path resolves to itself under the root.
    const base = realpathSync(root);
    return sortedPaths(paths.filter((path) => !excluded?.has(path))).map((path) => {
        const { size, mtimeMs } = statSync(join(base, path));
        return { file: { path, size, extension: fileExtension(path) }, mtimeMs };
    });
};

/** Whether `projectFiles` lists this file, answered without walking the other folders. */
export const isProjectFile = (root: string, file: string): boolean => {
    const ignored = localIgnoreMatcher(root);
    const parts = file.split("/");
    let directory = "";
    for (const [index, name] of parts.entries()) {
        const path = directory ? `${directory}/${name}` : name;
        if (!managedFile(path)) return false;
        let entries: ReturnType<typeof readDirectory>;
        try {
            entries = readDirectory(join(root, directory));
        } catch {
            return false;
        }
        // An exact name from the listing, as the walk compares them.
        const entry = entries.find((item) => item.name === name);
        if (!entry || entry.isSymbolicLink()) return false;
        if (index < parts.length - 1) {
            if (!entry.isDirectory() || ignored?.(`${path}/`)) return false;
        } else if (!entry.isFile() || ignored?.(path)) return false;
        directory = path;
    }
    return ignored ? true : !ignoredFiles(root, [file]).has(file);
};
const readDirectory = (path: string) => readdirSync(path, { withFileTypes: true });

export const filesSnapshot = (root: string) => {
    const manifest = readManifest(root);
    if (manifest.errors.length) throw new Error(manifest.errors.join("\n"));
    const inventory = projectInventory(root);
    const layout: FileLayout = manifest.files ?? parseFileLayout({});
    const hash = createHash("sha256");
    hash.update(
        existsSync(join(root, manifestFile(root)))
            ? readFileSync(join(root, manifestFile(root)))
            : "",
    );
    for (const { file, mtimeMs } of inventory)
        hash.update(file.path).update(String(mtimeMs)).update(String(file.size));
    for (const file of translationFiles(root))
        hash.update(file).update(fileSig(textfilePath(root, file)));
    const docs = flattenTree(manifest.tree);
    const routes = documentRoutes(docs);
    return {
        files: inventory.map(({ file }) => file),
        layout,
        revision: hash.digest("hex"),
        documents: Object.fromEntries(
            docs.filter(isContentPage).map(({ id }) => [docFile(id, layout), routes.path(id)]),
        ),
    };
};

export const uploadFile = (root: string, input: Record<string, unknown>): { file: string } => {
    if (typeof input.name !== "string" || !managedFile(input.name) || input.name.includes("/"))
        throw new Error("Invalid file name");
    if (typeof input.data !== "string") throw new Error("Invalid file content");
    const data = Buffer.from(input.data, "base64");
    if (data.length > MAX_FILE_UPLOAD_BYTES) throw new Error("File exceeds 64 MiB");
    if (data.toString("base64") !== input.data) throw new Error("Invalid file content");
    const manifest = readManifest(root);
    if (manifest.errors.length) throw new Error(manifest.errors.join("\n"));
    const directory = checkedDirectory(
        root,
        input.directory ?? manifest.files?.uploadDirectory ?? "",
    );
    const initial = posix.join(directory, input.name);
    assertNotExecutable(initial);
    const extension = posix.extname(initial);
    const stem = initial.slice(0, initial.length - extension.length);
    let temp: string | undefined;
    try {
        for (let index = 1; ; index++) {
            const file = index === 1 ? initial : `${stem}-${index}${extension}`;
            const path = projectFilePath(root, file);
            if (!existsSync(path)) {
                if (!temp) {
                    mkdirSync(dirname(path), { recursive: true });
                    temp = join(dirname(path), `.upload-${randomUUID()}.tmp`);
                    writeFileSync(temp, data, { flag: "wx" });
                }
                try {
                    linkSync(temp, path);
                    return { file };
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
                }
            }
            const existing = projectFilePath(root, file);
            const stat = statSync(existing);
            if (stat.isFile() && stat.size === data.length && readFileSync(existing).equals(data))
                return { file };
        }
    } finally {
        if (temp) rmSync(temp, { force: true });
    }
};

const imageDestination = (source: string): number => {
    let depth = 0;
    for (let i = source.indexOf("["); i < source.length; i++) {
        const char = source[i];
        if (char === "\\") {
            i++;
            continue;
        }
        if (char === "`") {
            const marker = /^`+/.exec(source.slice(i))?.[0] ?? "`";
            const end = source.indexOf(marker, i + marker.length);
            if (end >= 0) {
                i = end + marker.length - 1;
                continue;
            }
        }
        if (char === "[") depth++;
        if (char === "]" && --depth === 0) return source[i + 1] === "(" ? i + 2 : -1;
    }
    return -1;
};

/** Rewrite destinations only: examples, labels, titles and code stay byte-for-byte intact. */
export const rewriteFileLinks = (raw: string, moves: ReadonlyMap<string, string>): string => {
    if (!moves.size) return raw;
    const changes: SourceEdit[] = [];
    const tree = parseMdast(raw);
    visit(tree, (node) => {
        if (node.type === "code" && node.lang === "callouth" && node.position) {
            const block = codeBlockAt(raw, node.position.start.offset ?? 0);
            const before = block.code.split("\n");
            const after = rewriteFileLinks(block.code, moves).split("\n");
            for (const [index, text] of after.entries()) {
                const from = block.offsets[index];
                if (text !== before[index] && from !== undefined)
                    changes.push({ from, to: from + (before[index]?.length ?? 0), text });
            }
        }
        if (node.type !== "image" && node.type !== "link" && node.type !== "definition") return;
        let file: string;
        try {
            file = parseFileReference(node.url, true).file.replace(/^(\.\/)+/, "");
        } catch {
            return;
        }
        if (isRemoteTextfile(file)) return;
        const next = moves.get(file);
        if (!next) return;
        if (!localFile(next))
            throw new Error("Cannot move a referenced file outside its manifest's folder");
        const from = node.position?.start.offset;
        const to = node.position?.end.offset;
        if (from === undefined || to === undefined)
            throw new Error(`Cannot update reference: ${node.url}`);
        const source = raw.slice(from, to);
        const head =
            node.type === "definition"
                ? /^\[[\s\S]*?\]:\s*/.exec(source)?.[0].length
                : node.type === "image"
                  ? imageDestination(source)
                  : source.indexOf(
                        "](",
                        Math.max(0, (node.children.at(-1)?.position?.end.offset ?? from) - from),
                    ) + 2;
        if (!head || head < 2) throw new Error(`Cannot update reference: ${node.url}`);
        const start = head + (source.slice(head).match(/^\s*/)?.[0].length ?? 0);
        let end = start;
        if (source[start] === "<") end = source.indexOf(">", start) + 1;
        else {
            let depth = 0;
            for (; end < source.length; end++) {
                const ch = source[end];
                if (ch === "\\") {
                    end++;
                    continue;
                }
                if (ch === "(") depth++;
                if (ch === ")") {
                    if (!depth) break;
                    depth--;
                }
                if (/\s/.test(ch ?? "")) break;
            }
        }
        if (end <= start) throw new Error(`Cannot update reference: ${node.url}`);
        const check = parseMdast(`[x](${source.slice(start, end)})`).children[0];
        if (
            check?.type !== "paragraph" ||
            check.children[0]?.type !== "link" ||
            check.children[0].url !== node.url
        )
            throw new Error(`Cannot update reference: ${node.url}`);
        const suffix = node.url.search(/[?#]/);
        const fragment = suffix < 0 ? "" : node.url.slice(suffix);
        changes.push({ from: from + start, to: from + end, text: termFileUrl(next) + fragment });
    });
    visit(tree, "html", (node) => {
        for (const { url, from, to } of markupReferences(node)) {
            if (/^(?:[a-z][\w+.-]*:|[/#])/i.test(url)) continue;
            const file = parseFileReference(url, true).file.replace(/^(\.\/)+/, "");
            const next = moves.get(file);
            const start = node.position?.start.offset;
            if (!next || start === undefined) continue;
            // Quote markers are absent from the node's value, so its offsets no longer match.
            if (raw.slice(start + from, start + to) !== node.value.slice(from, to))
                throw new Error(`Cannot update reference: ${url}`);
            const suffix = url.search(/[?#]/);
            changes.push({
                from: start + from,
                to: start + to,
                text: (termFileUrl(next) + (suffix < 0 ? "" : url.slice(suffix))).replace(
                    /&/g,
                    "&amp;",
                ),
            });
        }
    });
    return applySourceEdits(raw, changes);
};

/** Included documents keep references relative to their own manifest, not the selected root. */
export const rebaseFileLinks = (raw: string, origin?: string): string => {
    if (!origin?.includes("/")) return raw;
    const { links, embeds } = dependencyUrls(raw);
    const moves = new Map<string, string>();
    for (const url of [...links, ...embeds]) {
        if (/^(?:[a-z][\w+.-]*:|[/#])/i.test(url)) continue;
        const file = parseFileReference(url, true).file.replace(/^(\.\/)+/, "");
        if (formatReference(file) !== undefined) continue;
        if (localFile(file)) moves.set(file, posix.join(posix.dirname(origin), file));
    }
    return rewriteFileLinks(raw, moves);
};

const rewriteManifestPaths = (
    manifest: ParsedManifest,
    moves: ReadonlyMap<string, string>,
): boolean => {
    let changed = false;
    const rewrite = (file: string): string => {
        const next = moves.get(file) ?? file;
        if (!localFile(next))
            throw new Error("Cannot move a referenced file outside its manifest's folder");
        changed ||= next !== file;
        return next;
    };
    for (const record of [manifest.files?.documents, manifest.files?.icons, manifest.themeIcons])
        if (record) for (const [id, file] of Object.entries(record)) record[id] = rewrite(file);
    if (manifest.files?.uploadDirectory && manifest.files.uploadDirectory !== ".")
        manifest.files.uploadDirectory = rewrite(manifest.files.uploadDirectory);
    if (manifest.icon) manifest.icon = rewrite(manifest.icon);
    if (manifest.licence) manifest.licence = rewrite(manifest.licence);
    if (manifest.gitignore && moves.has(manifest.gitignore))
        manifest.gitignore = rewrite(manifest.gitignore);
    const settings = manifest.formats ?? {};
    const rewriteViewer = (source: string) => {
        const file = formatViewerSource(source);
        return localFile(file) && moves.has(file) ? rewrite(file) : source;
    };
    for (const [format, sources] of Object.entries(settings)) {
        if (sources.viewer) sources.viewer = rewriteViewer(sources.viewer);
        if (sources.inline_viewers)
            sources.inline_viewers = sources.inline_viewers.map((entry) => {
                if (typeof entry === "string") return rewriteViewer(entry);
                const icon = entry.svg?.replace(/^\.\//, "");
                return {
                    ...entry,
                    path: rewriteViewer(entry.path),
                    ...(icon && moves.has(icon) ? { svg: rewrite(icon) } : {}),
                };
            });
        if (sources.folders)
            sources.folders = sources.folders.map((folder) =>
                folder === "." ? folder : rewrite(folder),
            );
        if (sources.files) {
            sources.files = sources.files.map(rewrite);
            for (const file of sources.files.filter((file) => fileFormat(file) !== format)) {
                const extension = fileFormat(file);
                if (!Object.hasOwn(settings, extension)) settings[extension] = {};
                const target = settings[extension] ?? { files: [] };
                target.files = [...new Set([...(target.files ?? []), file])];
            }
            sources.files = sources.files.filter((file) => fileFormat(file) === format);
        }
    }
    for (const format of manifest.subformats ?? []) {
        format.schema = rewrite(format.schema);
        if (format.files) format.files = format.files.map(rewrite);
        if (format.icon) format.icon = rewrite(format.icon);
    }
    const visit = (nodes: DocNode[]) => {
        for (const node of nodes) {
            const reference = node.url && libraryReference(node.url);
            if (reference) node.url = libraryUrl({ ...reference, file: rewrite(reference.file) });
            else if (node.url && ["manifest", "file"].includes(pageUrlKind(node.url)))
                node.url = rewrite(node.url);
            visit(node.children);
        }
    };
    visit(manifest.tree);
    return changed;
};

export const updateFiles = (root: string, input: Record<string, unknown>) => {
    const snapshot = filesSnapshot(root);
    if (input.revision !== snapshot.revision)
        throw new Error("Files changed. Reload before retrying.");
    const manifest = readManifest(root);
    if (input.action === "directory") {
        const directory = checkedDirectory(root, input.directory);
        const file = manifestFile(root);
        const raw = existsSync(join(root, file)) ? readTextfile(root, file) : null;
        const parsed = parseDocument(raw ?? "docs: []\n");
        const yaml = isSeq(parsed.contents) ? new Document({ docs: parsed.toJS() }) : parsed;
        const key = manifest.format
            ? ["system", "files", "upload_directory"]
            : ["files", "uploadDirectory"];
        yaml.setIn(key, directory || ".");
        if (!writeTextfile(root, file, yaml.toString(), raw))
            throw new Error("Manifest changed. Reload before retrying.");
        return filesSnapshot(root);
    }
    const layout = snapshot.layout;
    const paths = snapshot.files.map((file) => file.path);
    const skillManifests = new Map([
        [manifestFile(root), manifest.skills ?? []],
        ...(manifest.includedManifests ?? []).map(
            (file) =>
                [file, parseManifestText(readTextfile(root, file), file).skills ?? []] as const,
        ),
    ]);
    const skillDirectories = [...skillManifests].flatMap(([file, skills]) =>
        skills.map((skill) => `${posix.join(posix.dirname(file), posix.dirname(skill))}/`),
    );
    const skillFile = (file: string) =>
        !!skillManifests.get(file)?.length ||
        skillDirectories.some((directory) => file.startsWith(directory));
    const pages = flattenTree(manifest.tree);
    const moves = new Map<string, string>();
    const directoryMoves = new Map<string, string>();
    if (input.action === "layout") {
        if (typeof input.enabled !== "boolean") throw new Error("Invalid layout setting");
        layout.defaultLayout = input.enabled;
    } else if (input.action === "restructure") {
        const taken = new Set(paths);
        for (const file of paths) {
            if (file.startsWith("themes/") || isRemoteSourceFile(file) || skillFile(file)) continue;
            let target = defaultFilePath(file);
            if (target === file) continue;
            const ext = posix.extname(target);
            const stem = target.slice(0, target.length - ext.length);
            for (let index = 2; taken.has(target); index++) target = `${stem}-${index}${ext}`;
            taken.add(target);
            moves.set(file, target);
        }
    } else if (input.action === "rename") {
        if (typeof input.file !== "string" || !paths.includes(input.file))
            throw new Error("File not found");
        if (!localFile(input.name) || input.name.includes("/"))
            throw new Error("Invalid file name");
        if (
            flattenTree(manifest.tree).some(
                (node) => isContentPage(node) && docFile(node.id, layout) === input.file,
            ) &&
            !isDocumentFileName(input.name)
        )
            throw new Error("Enter a file name ending in .md");
        const target = posix.join(posix.dirname(input.file), input.name);
        if (!managedFile(target)) throw new Error("Invalid file name");
        if (target !== input.file) moves.set(input.file, target);
    } else if (input.action === "move") {
        if (
            !Array.isArray(input.paths) ||
            !input.paths.length ||
            input.paths.some((path) => !managedFile(path)) ||
            typeof input.directory !== "string" ||
            (input.directory && !managedFile(input.directory))
        )
            throw new Error("Invalid move");
        const selected = (input.paths as string[]).filter(
            (path, i, all) => !all.some((parent, j) => i !== j && path.startsWith(`${parent}/`)),
        );
        const directory = input.directory;
        const picked = paths.filter((path) =>
            selected.some((item) => path === item || path.startsWith(`${item}/`)),
        );
        if (
            !picked.length ||
            selected.some(
                (path) => !picked.some((file) => file === path || file.startsWith(`${path}/`)),
            )
        )
            throw new Error("File not found");
        for (const item of selected) {
            if (directory === item || directory.startsWith(`${item}/`))
                throw new Error("Cannot move a folder into itself");
            const target = directory
                ? `${directory}/${posix.basename(item)}`
                : posix.basename(item);
            if (
                manifest.defaultSubformatFolder === item ||
                manifest.defaultSubformatFolder?.startsWith(`${item}/`)
            )
                manifest.defaultSubformatFolder =
                    target + manifest.defaultSubformatFolder.slice(item.length);
            if (!paths.includes(item)) {
                directoryMoves.set(item, target);
                for (const file of paths.filter((file) => file.startsWith(`${item}/`))) {
                    let folder = posix.dirname(file);
                    while (folder.startsWith(`${item}/`)) {
                        directoryMoves.set(folder, target + folder.slice(item.length));
                        folder = posix.dirname(folder);
                    }
                }
            }
            for (const file of picked.filter(
                (path) => path === item || path.startsWith(`${item}/`),
            )) {
                const next = target + file.slice(item.length);
                if (next !== file) moves.set(file, next);
            }
        }
    } else throw new Error("Unknown file action");
    if ([...moves].some(([source, target]) => skillFile(source) || skillFile(target)))
        throw new Error(
            "Keep configured skill directories intact; edit system.skills to relocate a skill",
        );
    if (
        [...moves].some(
            ([source, target]) => isRemoteSourceFile(source) || isRemoteSourceFile(target),
        )
    )
        throw new Error("Remote document sources are read-only");
    for (const [source, target] of [...moves]) {
        const directory = manifestDirectory(sourceOrigin(manifest, source));
        for (const [theme, file] of Object.entries(
            themeVariants(root, source, themeNames(join(root, directory)), manifest),
        ))
            moves.set(
                file,
                target.startsWith(directory)
                    ? directory + themeVariantFile(target.slice(directory.length), theme)
                    : themeVariantFile(target, theme),
            );
    }
    const translated = translationFiles(root);
    const origins = new Map(
        pages.filter(isContentPage).map((node) => [docFile(node.id, manifest.files), node.origin]),
    );
    for (const [source, target] of [...moves]) {
        if (!source.endsWith(".md") || translated.includes(source) || source.startsWith("locales/"))
            continue;
        const origin = origins.get(source);
        for (const language of translationLanguages(
            origin ? join(root, posix.dirname(origin)) : root,
        )) {
            const file = translationFile(source, language, origin);
            if (translated.includes(file))
                moves.set(
                    file,
                    translationFile(
                        target,
                        language,
                        origin ? (moves.get(origin) ?? origin) : undefined,
                    ),
                );
        }
    }
    for (const [source, origin] of [...origins]) {
        if (!origin) continue;
        for (const language of translationLanguages(join(root, posix.dirname(origin)))) {
            const file = translationFile(source, language, origin);
            if (translated.includes(file)) origins.set(file, origin);
        }
    }
    assertNotExecutable(...moves.values());
    if (new Set(moves.values()).size !== moves.size) throw new Error("Duplicate destination");
    for (const target of moves.values()) {
        const path = textfilePath(root, target);
        if (existsSync(path)) throw new Error(`File already exists: ${target}`);
    }
    for (const node of pages) {
        if (!isContentPage(node)) continue;
        const { id } = node;
        const file = docFile(id, layout);
        const icon = docIconFile(id, layout);
        if (moves.has(file)) layout.documents[id] = moves.get(file) as string;
        if (moves.has(icon) || (moves.has(file) && existsSync(textfilePath(root, icon)))) {
            layout.icons ??= {};
            layout.icons[id] = moves.get(icon) ?? icon;
        }
    }
    const rawManifest = existsSync(join(root, manifestFile(root)))
        ? readFileSync(join(root, manifestFile(root)), "utf8")
        : null;
    const parsed = parseDocument(rawManifest ?? "docs: []\n");
    const yaml = isSeq(parsed.contents) ? new Document({ docs: parsed.toJS() }) : parsed;
    manifest.files = layout;
    if (manifest.icon && moves.has(manifest.icon)) manifest.icon = moves.get(manifest.icon);
    if (manifest.licence) manifest.licence = moves.get(manifest.licence) ?? manifest.licence;
    if (manifest.themeIcons)
        for (const [theme, file] of Object.entries(manifest.themeIcons))
            manifest.themeIcons[theme] = moves.get(file) ?? file;
    const schemaWrites = rewriteSchemaFiles(
        root,
        (manifest.subformats ?? []).map((subformat) => subformat.schema),
        paths,
        moves,
    );
    for (const subformat of manifest.subformats ?? []) {
        subformat.schema = moves.get(subformat.schema) ?? subformat.schema;
        if (subformat.files)
            subformat.files = subformat.files.map((file) => moves.get(file) ?? file);
        if (subformat.icon) subformat.icon = moves.get(subformat.icon) ?? subformat.icon;
    }
    if (manifest.format === undefined) {
        yaml.set("files", layout);
        if (manifest.icon) yaml.set("icon", manifest.icon);
        if (manifest.subformats) yaml.set("subformats", manifest.subformats);
        if (manifest.defaultSubformatFolder)
            yaml.set("default_subformat_folder", manifest.defaultSubformatFolder);
    }
    const writes: { file: string; data: Buffer; base: Buffer | null; mode?: number }[] = [];
    const links = new Map(moves);
    const localMoves = (owner?: string): ReadonlyMap<string, string> => {
        if (!owner) return new Map([...moves, ...directoryMoves]);
        const before = posix.dirname(owner);
        const after = posix.dirname(moves.get(owner) ?? owner);
        return new Map(
            [...paths, ...directoryMoves.keys()].flatMap((file) => {
                const from = posix.relative(before, file);
                if (!localFile(from)) return [];
                const to = posix.relative(
                    after,
                    moves.get(file) ?? directoryMoves.get(file) ?? file,
                );
                return from === to ? [] : [[from, to] as const];
            }),
        );
    };
    for (const file of [...new Set([...paths, ...translated])].filter(
        (file) => /\.(md|callouth|html|htm|svg|css)$/.test(file) || schemaWrites.has(file),
    )) {
        const base = readFileSync(textfilePath(root, file));
        const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(base);
        const next =
            schemaWrites.get(file) ??
            (/\.(md|callouth)$/.test(file)
                ? rewriteFileLinks(
                      raw,
                      localMoves(
                          origins.has(file) ? origins.get(file) : sourceOrigin(manifest, file),
                      ),
                  )
                : moves.size
                  ? assetReferences(raw, fileExtension(file), (url) => {
                        if (!url || /^(?:[a-z][\w+.-]*:|[/#])/i.test(url)) return url;
                        const path = decodeURIComponent(url.split(/[?#]/)[0] ?? "");
                        if (!path) return url;
                        const source = posix.normalize(posix.join(posix.dirname(file), path));
                        const target = moves.get(source) ?? source;
                        const owner = moves.get(file) ?? file;
                        if (target === source && posix.dirname(owner) === posix.dirname(file))
                            return url;
                        const relative = posix.relative(posix.dirname(owner), target);
                        return (
                            relative.split("/").map(encodeURIComponent).join("/") +
                            url.slice(url.search(/[?#]|$/))
                        );
                    })
                  : raw);
        const data = Buffer.from(next);
        if (base.equals(data)) continue;
        links.delete(file);
        const target = moves.get(file) ?? file;
        writes.push({
            file: target,
            data,
            base: target === file ? base : null,
            mode: statSync(textfilePath(root, file)).mode,
        });
    }
    const preserveFolderSources = (definition: ParsedManifest, owner?: string) => {
        if (input.action !== "restructure") return;
        const folder = owner ? posix.dirname(owner) : ".";
        for (const [extension, sources] of Object.entries(definition.formats ?? {})) {
            if (!sources.folders?.length) continue;
            // Preserve membership when restructuring scatters a configured folder across types.
            const selected = paths
                .filter(
                    (file) =>
                        fileFormat(file) === extension &&
                        sources.folders?.some((source) => {
                            const prefix = posix.join(folder, source);
                            return prefix === "." || file.startsWith(`${prefix}/`);
                        }),
                )
                .map((file) => posix.relative(folder, file));
            sources.files = [...new Set([...(sources.files ?? []), ...selected])];
            delete sources.folders;
        }
    };
    for (const file of manifest.includedManifests ?? []) {
        const base = readFileSync(textfilePath(root, file));
        const definition = parseManifestText(base.toString("utf8"), file);
        if (definition.errors.length) throw new Error(definition.errors.join(" / "));
        preserveFolderSources(definition, file);
        if (!rewriteManifestPaths(definition, localMoves(file)) && input.action !== "restructure")
            continue;
        const content = serializeManifest(definition.tree, definition);
        const errors = parseManifestText(content, file).errors;
        if (errors.length) throw new Error(errors.join(" / "));
        links.delete(file);
        const target = moves.get(file) ?? file;
        writes.push({
            file: target,
            data: Buffer.from(content),
            base: target === file ? base : null,
            mode: statSync(textfilePath(root, file)).mode,
        });
    }
    preserveFolderSources(manifest);
    rewriteManifestPaths(manifest, localMoves());
    const nextManifest =
        manifest.format !== undefined
            ? serializeManifest(manifest.tree, manifest)
            : yaml.toString();
    const errors = parseManifestText(nextManifest, manifestFile(root)).errors;
    if (errors.length) throw new Error(errors.join(" / "));
    writes.push({
        file: manifestFile(root),
        base: rawManifest === null ? null : Buffer.from(rawManifest),
        data: Buffer.from(nextManifest),
    });
    const originalModes = new Map(
        [...moves.keys()].map((file) => [file, statSync(textfilePath(root, file)).mode]),
    );
    const originals = new Map(
        [...moves.keys()].map((file) => [
            file,
            {
                signature: fileSig(textfilePath(root, file)),
                data: links.has(file) ? undefined : readFileSync(textfilePath(root, file)),
            },
        ]),
    );
    const linked: [string, string][] = [];
    const completed: typeof writes = [];
    const removed: string[] = [];
    try {
        for (const [source, target] of links) {
            const destination = textfilePath(root, target);
            mkdirSync(dirname(destination), { recursive: true });
            linkSync(textfilePath(root, source), destination);
            linked.push([source, target]);
        }
        for (const write of writes) {
            const path = textfilePath(root, write.file);
            mkdirSync(dirname(path), { recursive: true });
            if (write.base === null)
                writeFileSync(path, write.data, { flag: "wx", mode: write.mode });
            else if (
                !writeTextfile(
                    root,
                    write.file,
                    write.data.toString("utf8"),
                    write.base.toString("utf8"),
                )
            )
                throw new Error(`File changed: ${write.file}`);
            completed.push(write);
        }
        for (const [file, base] of originals) {
            if (fileSig(textfilePath(root, file)) !== base.signature)
                throw new Error(`File changed: ${file}`);
        }
        for (const file of originals.keys()) {
            unlinkSync(textfilePath(root, file));
            removed.push(file);
        }
    } catch (error) {
        for (const file of removed) {
            const original = originals.get(file);
            if (original?.data)
                writeFileSync(textfilePath(root, file), original.data, {
                    flag: "wx",
                    mode: originalModes.get(file),
                });
            else linkSync(textfilePath(root, moves.get(file) as string), textfilePath(root, file));
        }
        for (const write of completed.reverse()) {
            const path = textfilePath(root, write.file);
            if (!readFileSync(path).equals(write.data)) continue;
            if (write.base === null) unlinkSync(path);
            else writeFileSync(path, write.base);
        }
        for (const [source, target] of linked) {
            const src = textfilePath(root, source);
            const dest = textfilePath(root, target);
            if (existsSync(dest) && statSync(src).ino === statSync(dest).ino) unlinkSync(dest);
        }
        throw error;
    }
    for (const file of moves.keys()) {
        let dir = posix.dirname(file);
        while (dir !== ".") {
            try {
                rmdirSync(join(root, dir));
            } catch {
                break;
            }
            dir = posix.dirname(dir);
        }
    }
    return filesSnapshot(root);
};
