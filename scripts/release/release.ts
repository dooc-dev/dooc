import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const repo = "dooc-dev/dooc";
const gh = (args: string[]): string =>
    execFileSync("gh", args[0] === "api" ? args : [...args, "--repo", repo], {
        encoding: "utf8",
        timeout: 30_000,
        stdio: ["ignore", "pipe", "inherit"],
    });

interface Run {
    databaseId: number;
    displayTitle: string;
    url: string;
}
interface Progress {
    status: string;
    conclusion: string;
    jobs: {
        databaseId: number;
        name: string;
        conclusion: string;
        steps: { name: string; status: string; conclusion: string }[];
    }[];
}

function unassignedMacJob(progress: Progress, command: typeof gh) {
    if (progress.conclusion !== "failure") return;
    const publish = progress.jobs.find((job) => job.name === "release");
    if (publish?.conclusion !== "skipped" || publish.steps.length) return;
    const pending = progress.jobs.filter((job) => job !== publish && job.conclusion !== "success");
    const job = pending[0];
    if (
        pending.length !== 1 ||
        !job?.name.startsWith("binaries / build (macos-") ||
        job.conclusion !== "cancelled" ||
        job.steps.length
    )
        return;

    // Manual cancellations have the same job conclusion. Require GitHub's runner diagnosis.
    const reason = command([
        "api",
        `repos/${repo}/check-runs/${job.databaseId}/annotations`,
        "--jq",
        '.[] | select(.annotation_level == "failure") | .message',
    ]);
    if (
        reason.trim() ===
        "The job was not acquired by Runner of type hosted even after multiple attempts"
    )
        return job.databaseId;
}

export async function release(
    target: string,
    bump: string,
    command = gh,
    pause = () => setTimeout(5000),
    now = Date.now,
): Promise<{ version: string; url: string }> {
    if (!["dooc", "dooc-plugin"].includes(target)) throw new Error("Expected dooc or dooc-plugin");
    if (!["patch", "minor", "major"].includes(bump))
        throw new Error("Expected patch, minor or major");
    const workflow = target === "dooc" ? "release.yml" : "publish-plugin.yml";
    const publishedStep =
        target === "dooc"
            ? /^Publish GitHub release dooc-(v\d+\.\d+\.\d+)$/
            : /^Publish npm package (v\d+\.\d+\.\d+)$/;
    const requestId = randomUUID();
    const title = `Release ${target} ${bump} ${requestId}`;
    const timeout = 30 * 60_000;
    let deadline = now() + timeout;
    let retriedJob: number | undefined;
    command([
        "workflow",
        "run",
        workflow,
        "--ref",
        "main",
        "-f",
        `bump=${bump}`,
        "-f",
        `request_id=${requestId}`,
    ]);
    console.error(`status: waiting\nrequest: ${requestId}`);
    let run: Run | undefined;
    while (now() < deadline) {
        if (!run) {
            const runs: Run[] = JSON.parse(
                command([
                    "run",
                    "list",
                    "--workflow",
                    workflow,
                    "--event",
                    "workflow_dispatch",
                    "--branch",
                    "main",
                    "--limit",
                    "100",
                    "--json",
                    "databaseId,displayTitle,url",
                ]),
            );
            run = runs.find((candidate) => candidate.displayTitle === title);
            if (run) console.error(`workflow: ${run.url}`);
        }
        if (run) {
            const progress: Progress = JSON.parse(
                command([
                    "run",
                    "view",
                    String(run.databaseId),
                    "--json",
                    "status,conclusion,jobs",
                ]),
            );
            for (const step of progress.jobs.flatMap((job) => job.steps)) {
                const version = publishedStep.exec(step.name)?.[1];
                if (!version) continue;
                if (step.status === "completed" && step.conclusion === "success") {
                    return { version, url: run.url };
                }
            }
            if (progress.status === "completed") {
                // The previous attempt can still be visible just after GitHub accepts a rerun.
                if (
                    retriedJob !== undefined &&
                    progress.jobs.some((job) => job.databaseId === retriedJob)
                ) {
                    await pause();
                    continue;
                }
                const retry =
                    target === "dooc" && retriedJob === undefined
                        ? unassignedMacJob(progress, command)
                        : undefined;
                if (retry === undefined)
                    throw new Error(
                        `Release did not finish publishing (${progress.conclusion}): ${run.url}`,
                    );
                command(["run", "rerun", String(run.databaseId), "--failed"]);
                retriedJob = retry;
                deadline = now() + timeout;
                console.error(`No hosted macOS runner was assigned. Retrying once in ${run.url}`);
            }
        }
        await pause();
    }
    throw new Error(
        `Timed out waiting for release; inspect the existing run before retrying: ${run?.url ?? requestId}`,
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    release(process.argv[2] ?? "", process.argv[3] ?? "").then(
        ({ version, url }) =>
            console.log(`status: success\nphase: published\nworkflow: ${url}\nversion: ${version}`),
        (error) => {
            console.error(
                `status: error\nmessage: ${error instanceof Error ? error.message : String(error)}`,
            );
            process.exitCode = 1;
        },
    );
}
