import { execFile } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { projectRoot } from "../../engine/src/compiler/manifest.js";
import { textfilePath } from "../../engine/src/compiler/textfile.js";
import { git } from "./git.js";

/** Read exact blobs and modes. Git archives can omit or rewrite sources through .gitattributes. */
export const gitDocumentSnapshot = async (
    root: string,
    manifest: string,
    revision: string,
    destination: string,
): Promise<string> => {
    if (!/^[a-f\d]{40}(?:[a-f\d]{24})?$/.test(revision))
        throw new Error("Invalid document revision");
    const tree = await git(root, ["ls-tree", "-rlz", revision, "--", "."]);
    const entries = [];
    let bytes = 0;
    for (const record of tree.split("\0")) {
        const tab = record.indexOf("\t");
        const [mode, type, id, length] = record.slice(0, tab).split(/\s+/);
        const name = record.slice(tab + 1);
        // The tree contains tracked files only. Reapplying its ignore rules would hide tracked inputs.
        if (
            type !== "blob" ||
            !id ||
            basename(name) === ".gitignore" ||
            name.split("/").includes(".git")
        )
            continue;
        const size = Number(length);
        bytes += size;
        if (bytes > 256 * 1024 * 1024) throw new Error("Historical document exceeds 256 MiB");
        entries.push({ name, id, mode, size });
    }
    const batch = promisify(execFile)("git", ["-C", root, "cat-file", "--batch"], {
        encoding: "buffer",
        timeout: 30_000,
        maxBuffer: bytes + entries.length * 128 + 1024,
    });
    batch.child.stdin?.on("error", () => {
        /* execFile reports process failures. */
    });
    batch.child.stdin?.end(
        entries.map((entry) => entry.id).join("\n") + (entries.length ? "\n" : ""),
    );
    const { stdout } = await batch;
    mkdirSync(destination, { recursive: true });
    let offset = 0;
    for (const { name, id, mode, size } of entries) {
        const end = stdout.indexOf(10, offset);
        if (
            stdout.toString("ascii", offset, end) !== `${id} blob ${size}` ||
            stdout[end + size + 1] !== 10
        )
            throw new Error(`Incomplete historical blob: ${name}`);
        const data = stdout.subarray(end + 1, end + 1 + size);
        offset = end + size + 2;
        const path = textfilePath(destination, name);
        mkdirSync(dirname(path), { recursive: true });
        if (mode === "120000") {
            const target = data.toString("utf8");
            const rel = relative(destination, resolve(dirname(path), target));
            if (isAbsolute(target) || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
                throw new Error("Historical symlink points outside the document root");
            symlinkSync(target, path);
        } else writeFileSync(path, data, { mode: mode === "100755" ? 0o755 : 0o644 });
    }
    return projectRoot(join(destination, manifest));
};
