import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const archive = /^dooc-(darwin|linux)-(arm64|x64)\.tar\.gz$/;
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const line = (file: string, hash: string) => `${hash}  ${file}\n`;

export function archiveChecksums(sums: string) {
    const seen = new Set<string>();
    const entries = sums
        .trim()
        .split("\n")
        .map((row) => {
            const [hash = "", file = "", extra] = row.trim().split(/\s+/);
            if (!/^[0-9a-f]{64}$/.test(hash) || !archive.test(file) || seen.has(file) || extra)
                throw new Error(`Invalid checksum line: ${row}`);
            seen.add(file);
            return { file, sha256: hash };
        });
    if (seen.size !== 4) throw new Error("Expected all four native archives");
    return entries;
}

interface Asset {
    name: string;
    state: string;
    digest: string;
}

/** Each job owns distinct filenames. A retry may reuse identical uploads, never replace them. */
export function publishAssets(
    file: string,
    tag: string,
    commit: string,
    directory: string,
    gh: (args: string[]) => string,
) {
    if (!archive.test(file) && file !== "SHA256SUMS") throw new Error("Unknown release asset");
    if (!/^dooc-v\d+\.\d+\.\d+$/.test(tag) || !/^[0-9a-f]{40}$/.test(commit))
        throw new Error("Missing release identity");
    const repo = "dooc-dev/dooc";
    const ref = gh(["api", `repos/${repo}/git/ref/tags/${tag}`, "--jq", ".object.sha"]);
    if (ref.trim() !== commit) throw new Error(`Unexpected release commit for ${tag}`);
    const fetchAssets = (): Asset[] => {
        const release = JSON.parse(gh(["api", `repos/${repo}/releases/tags/${tag}`]));
        if (release.tag_name !== tag || release.draft) throw new Error(`Unpublished tag ${tag}`);
        return release.assets;
    };
    let assets = fetchAssets();
    function matches(name: string, hash: string) {
        const asset = assets.find((entry) => entry.name === name);
        if (!asset) return false;
        if (asset.state !== "uploaded" || asset.digest !== `sha256:${hash}`)
            throw new Error(`Conflicting release asset: ${name}`);
        return true;
    }
    function upload(name: string, hash: string) {
        if (matches(name, hash)) return;
        gh(["release", "upload", tag, join(directory, name), "--repo", repo]);
        assets = fetchAssets();
        if (!matches(name, hash)) throw new Error(`Cannot verify upload: ${name}`);
    }

    const bytes = readFileSync(join(directory, file));
    const hash = sha256(bytes);
    if (file === "SHA256SUMS") {
        for (const entry of archiveChecksums(bytes.toString("utf8"))) {
            const sidecar = sha256(line(entry.file, entry.sha256));
            if (!matches(entry.file, entry.sha256) || !matches(`${entry.file}.sha256`, sidecar))
                throw new Error(`Incomplete release: ${entry.file}`);
        }
    } else {
        // Make the checksum available before the executable can be downloaded.
        matches(file, hash);
        const checksum = line(file, hash);
        writeFileSync(join(directory, `${file}.sha256`), checksum);
        upload(`${file}.sha256`, sha256(checksum));
    }
    upload(file, hash);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    publishAssets(
        process.argv[2] ?? "",
        process.env.TAG ?? "",
        process.env.RELEASE_COMMIT ?? "",
        "build/releases",
        (args) => execFileSync("gh", args, { encoding: "utf8" }),
    );
}
