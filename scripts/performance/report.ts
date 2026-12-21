export interface Run {
    suite: number;
    samples: number;
    commit: string;
    dirty: boolean;
    inputs: string;
    platform: string;
    cpu: string;
    node: string;
    git: string;
    chromium: string;
}

export type Engine = "TypeScript" | "Rust Native" | "Wasm";

export interface Measurement {
    engine: Engine;
    implementation?: { profile: string; toolchain: string; digest: string; operations: string[] };
    median_ms: number;
    max_ms: number;
    bytes?: number;
    samples_ms?: number[];
}

export interface Report {
    measured_at: string;
    label?: string;
    retired?: string[];
    run: Run;
    peak_rss_mib?: number;
    cases: Record<string, Measurement>;
}

export function summarize(samples: number[], engine: Engine, bytes?: number): Measurement {
    if (!samples.length || samples.some((ms) => !Number.isFinite(ms) || ms < 0))
        throw new Error("Expected non-negative elapsed times");
    const sorted = [...samples].sort((a, b) => a - b);
    const half = Math.floor(sorted.length / 2);
    const middle =
        sorted.length % 2 ? sorted.slice(half, half + 1) : sorted.slice(half - 1, half + 1);
    return {
        engine,
        median_ms: Number((middle.reduce((a, b) => a + b) / middle.length).toFixed(2)),
        max_ms: Number(Math.max(...samples).toFixed(2)),
        bytes,
        samples_ms: samples,
    };
}

const revision = (run: Run) => run.commit.slice(0, 12) + (run.dirty ? " + local changes" : "");

export function summary(report: Report, previous?: Report, explicitBaseline = false): string {
    const { run, cases } = report;
    const differences = previous
        ? (
              ["suite", "inputs", "samples", "platform", "cpu", "node", "git", "chromium"] as const
          ).filter((key) => {
              if (key === "chromium" && run.chromium === "not run") return false;
              return previous.run[key] !== run[key];
          })
        : [];
    const differentEngine = (id: string) =>
        !explicitBaseline &&
        previous?.cases[id] &&
        (previous.cases[id].engine !== cases[id]?.engine ||
            previous.cases[id].implementation?.operations.join() !==
                cases[id]?.implementation?.operations.join());
    const lines = [
        "## dooc performance",
        "",
        `${report.measured_at} · ${revision(run)} · ${run.platform} · ${run.cpu}`,
        `Node ${run.node} · ${run.git} · Chromium ${run.chromium} · inputs \`${run.inputs.slice(0, 12)}\``,
        "",
        `Each operation ran once to warm up, then ${run.samples} more time${run.samples === 1 ? "" : "s"}.`,
        ...(report.peak_rss_mib === undefined
            ? []
            : [`The Node runner peaked at ${report.peak_rss_mib} MiB RSS.`]),
        ...(report.retired?.length
            ? ["", `Retired classes excluded from measurement: ${report.retired.join(", ")}.`]
            : []),
        "",
        !previous
            ? "First run. No baseline available."
            : differences.length
              ? `Comparison skipped because ${differences.join(", ")} changed.`
              : `Median change relative to ${previous.measured_at} (${revision(previous.run)}). Positive values mean slower.`,
        ...(!differences.length && Object.keys(cases).some(differentEngine)
            ? [
                  "Skipped operations whose engine changed. Use an explicit baseline to compare engines.",
              ]
            : []),
        "",
        "| Operation | Engine | Median (ms) | Max (ms) | Baseline engine | Baseline (ms) | Median change | Output (bytes) | Size change (bytes) |",
        "| --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |",
    ];
    for (const [id, result] of Object.entries(cases).sort(
        (a, b) => b[1].median_ms - a[1].median_ms,
    )) {
        const before = differences.length || differentEngine(id) ? undefined : previous?.cases[id];
        let change = "—";
        if (before && before.median_ms > 0) {
            const percent = (result.median_ms / before.median_ms - 1) * 100;
            change = `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`;
        }
        const sizeChange =
            before?.bytes !== undefined && result.bytes !== undefined
                ? result.bytes - before.bytes
                : "—";
        lines.push(
            `| ${id} | ${result.engine} | ${result.median_ms} | ${result.max_ms} | ${before?.engine ?? "—"} | ${before?.median_ms ?? "—"} | ${change} | ${result.bytes ?? "—"} | ${sizeChange} |`,
        );
    }
    return `${lines.join("\n")}\n`;
}
