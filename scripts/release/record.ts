import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse, stringify } from "yaml";

const folder = "dooc-docs/contents/release";

/** What the workflow knows about a release once its archives and package are built. */
export interface ReleaseFacts {
    version: string;
    date: string;
    repository: string;
    commit: string;
    packageName: string;
    integrity: string;
    sums: string;
    pullRequests: string[];
}

type ReleaseRecord = Record<string, unknown>;

/** Turns the unreleased record into the record of a published version. */
export function completeRelease(record: ReleaseRecord, facts: ReleaseFacts): ReleaseRecord {
    const { version, repository, packageName } = facts;
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid version ${version}`);
    if (!/^[0-9a-f]{40}$/.test(facts.commit)) throw new Error("Invalid source commit");
    const artifacts = facts.sums
        .trim()
        .split("\n")
        .map((line) => {
            const [sha256 = "", file = ""] = line.trim().split(/\s+/);
            if (!/^[0-9a-f]{64}$/.test(sha256) || !file)
                throw new Error(`Invalid checksum line: ${line}`);
            return { file, sha256 };
        });
    const tag = `dooc-v${version}`;
    const { changes, summary } = record;
    return {
        version,
        status: "Released",
        date: facts.date,
        tag,
        release: `https://github.com/${repository}/releases/tag/${tag}`,
        commit: facts.commit,
        summary: typeof summary === "string" && summary.trim() ? summary : `Release ${version}.`,
        ...(Array.isArray(changes) && changes.length ? { changes } : {}),
        npm: {
            package: packageName,
            version,
            url: `https://www.npmjs.com/package/${packageName}/v/${version}`,
            integrity: facts.integrity,
        },
        artifacts,
        ...(facts.pullRequests.length ? { pull_requests: [...new Set(facts.pullRequests)] } : {}),
    };
}

/** The record that collects changes after a release. */
export function nextRelease(version: string): ReleaseRecord {
    const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
    return {
        version: `${major}.${minor}.${patch + 1}`,
        status: "Unreleased",
        summary: `Changes since ${version}.`,
    };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const run = (command: string, args: string[]): string =>
        execFileSync(command, args, { encoding: "utf8" }).trim();
    const manifest: { name: string; version: string } = JSON.parse(
        readFileSync("package.json", "utf8"),
    );
    const { name: packageName, version } = manifest;
    const repository = process.env.GITHUB_REPOSITORY ?? "dooc-dev/dooc";
    const commit = process.env.GITHUB_SHA ?? run("git", ["rev-parse", "HEAD"]);
    const tarball = `build/packages/${packageName.replace("@", "").replace("/", "-")}-${version}.tgz`;
    const integrity = `sha512-${createHash("sha512").update(readFileSync(tarball)).digest("base64")}`;
    // Pull requests merged since the previous release of this package.
    const previous = run("git", ["tag", "--list", "dooc-v*", "--sort=-v:refname"]).split("\n")[0];
    const commits = run("git", [
        "log",
        "--format=%H",
        "--max-count=500",
        previous ? `${previous}..${commit}` : commit,
    ])
        .split("\n")
        .filter(Boolean);
    // A failed lookup must not stop a release whose package and archives are already tested.
    const pullRequests = commits.flatMap((sha) => {
        try {
            return run("gh", [
                "api",
                `repos/${repository}/commits/${sha}/pulls`,
                "--jq",
                ".[].html_url",
            ])
                .split("\n")
                .filter(Boolean);
        } catch (error) {
            console.error(`Pull requests of ${sha.slice(0, 12)} are unavailable: ${error}`);
            return [];
        }
    });
    const records = existsSync(folder)
        ? readdirSync(folder).filter((file) => file.endsWith(".release"))
        : [];
    const open = records.filter(
        (file) => parse(readFileSync(join(folder, file), "utf8"))?.status === "Unreleased",
    );
    if (open.length > 1) throw new Error(`Several unreleased records: ${open.join(", ")}`);
    const source = open[0] ? parse(readFileSync(join(folder, open[0]), "utf8")) : {};
    const released = completeRelease(source, {
        version,
        date: new Date().toISOString().slice(0, 10),
        repository,
        commit,
        packageName,
        integrity,
        sums: readFileSync("build/releases/SHA256SUMS", "utf8"),
        pullRequests,
    });
    if (open[0]) rmSync(join(folder, open[0]));
    const write = (record: ReleaseRecord) =>
        writeFileSync(
            join(folder, `${record.version}.release`),
            stringify(record, { lineWidth: 0 }),
        );
    write(released);
    write(nextRelease(version));
    console.log(`Completed the release record for dooc ${version}`);
}
