import type { Writable } from "node:stream";
import { stripVTControlCharacters, styleText } from "node:util";
import { log, spinner } from "@clack/prompts";
import type { DownloadProgress } from "../../engine/src/compiler/download-progress.js";

function safeText(value: string): string {
    return stripVTControlCharacters(value)
        .replace(/\p{Cc}|\p{Cf}/gu, " ")
        .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s<>"'`]+/giu, (value) => {
            try {
                const url = new URL(value);
                url.username = url.password = url.search = url.hash = "";
                return url.href;
            } catch {
                return "[invalid URL]";
            }
        });
}

function bytes(value: number): string {
    const size = Math.max(0, Number.isFinite(value) ? value : 0);
    const unit = Math.min(3, Math.floor(Math.log2(Math.max(1, size)) / 10));
    return `${unit ? (size / 1024 ** unit).toFixed(1) : Math.floor(size)} ${["B", "KiB", "MiB", "GiB"][unit]}`;
}

function amount(received: number, total?: number): string {
    return total !== undefined && Number.isFinite(total) && total > 0
        ? `${bytes(received)} / ${bytes(total)} (${Math.min(100, Math.floor((received / total) * 100))}%)`
        : bytes(received);
}

const frames = ["◒", "◐", "◓", "◑"];

export function createTerminal(output: Writable & { isTTY?: boolean } = process.stderr) {
    const rich =
        output.isTTY === true &&
        process.stdin.isTTY === true &&
        process.env.NO_COLOR === undefined &&
        !process.env.CI &&
        process.env.TERM !== "dumb";
    const options = { output, spacing: 0, withGuide: false };
    const active = new Map<string, DownloadProgress>();
    let progress: ReturnType<typeof spinner> | undefined;
    let updated = 0;
    let starting: { name: string; frame: number; timer: NodeJS.Timeout } | undefined;
    const color = (name: "cyan" | "green" | "yellow" | "red" | "gray" | "bold", text: string) =>
        rich ? styleText(name, text, { validateStream: false }) : text;
    const icons = {
        done: () => color("green", "✔"),
        warn: () => color("yellow", "▲"),
        failed: () => color("red", "✖"),
    };
    const row = (icon: string, name: string, value: string, note = "") =>
        `${icon} ${safeText(name).padEnd("Manifest".length)} : ${value}${note && ` ${note}`}`;
    const drawStarting = () => {
        // A download reports on the same line and is more specific.
        if (!starting || progress) return;
        const icon = color("cyan", frames[starting.frame++ % frames.length] ?? "");
        output.write(`\r\u001b[2K${row(icon, starting.name, color("gray", "starting"))}`);
    };
    const stopStarting = () => {
        if (!starting) return;
        clearInterval(starting.timer);
        starting = undefined;
        if (!progress) output.write("\r\u001b[2K");
    };
    const clear = () => {
        if (starting && !progress) output.write("\r\u001b[2K");
        progress?.clear();
        progress = undefined;
    };
    const close = () => {
        active.clear();
        clear();
        stopStarting();
    };
    const summary = () => {
        const downloads = [...active.values()];
        const received = downloads.reduce((sum, item) => sum + item.received, 0);
        const total = downloads.every((item) => item.total !== undefined)
            ? downloads.reduce((sum, item) => sum + (item.total ?? 0), 0)
            : undefined;
        const label =
            downloads.length === 1
                ? safeText(downloads[0]?.url ?? "")
                : `${downloads.length} files`;
        const detail = downloads.length === 1 ? downloads[0]?.detail : undefined;
        return `Downloading ${label} · ${detail === undefined ? amount(received, total) : safeText(detail)}`;
    };
    const render = () => {
        if (!rich) return;
        if (!active.size) return drawStarting();
        if (!progress) {
            progress = spinner({
                output,
                withGuide: false,
                onCancel: () => {
                    close();
                    process.exit(130);
                },
            });
            progress.start(summary());
        } else progress.message(summary());
    };
    const write = (label: string, message: string, tone: Parameters<typeof color>[0] = "gray") => {
        clear();
        log.message(`${color(tone, label)} ${safeText(message)}`, options);
        render();
    };
    return {
        /** Print a summary line per address, with an optional state beside it. */
        ready(
            endpoints: Record<string, string>,
            compact = false,
            notes: Record<string, { text: string; warn?: boolean }> = {},
        ) {
            clear();
            stopStarting();
            const entries = Object.entries(endpoints);
            log.message(
                compact
                    ? entries
                          .map(
                              ([name, value]) =>
                                  `${color("bold", safeText(name))}  ${color("cyan", safeText(value))}`,
                          )
                          .join("  ")
                    : entries.map(([name, value]) => {
                          const note = notes[name];
                          return row(
                              note?.warn ? icons.warn() : icons.done(),
                              name,
                              color("cyan", safeText(value)),
                              note && color("yellow", `(${safeText(note.text)})`),
                          );
                      }),
                options,
            );
            render();
        },
        manifest(file: string, created: boolean) {
            clear();
            const state = created ? color("green", "(created)") : color("gray", "(existing)");
            log.message(row(icons.done(), "Manifest", safeText(file), state), options);
            render();
        },
        /** Turn an icon beside the app until it is ready or fails. Pipes stay quiet. */
        starting(name: string) {
            if (!rich) return;
            stopStarting();
            starting = { name, frame: 0, timer: setInterval(drawStarting, 80) };
            starting.timer.unref();
            drawStarting();
        },
        failed(name: string) {
            clear();
            stopStarting();
            log.message(row(icons.failed(), name, color("red", "not started")), options);
            render();
        },
        info(message: string) {
            write("Info", message, "cyan");
        },
        warn(message: string) {
            write("Warning", message, "yellow");
        },
        error(message: string) {
            write("Error", message, "red");
        },
        operation(action: string, detail?: string) {
            write(new Date().toTimeString().slice(0, 8), `${action}${detail ? `  ${detail}` : ""}`);
        },
        download(event: DownloadProgress) {
            if (event.state === "complete" || event.state === "error") {
                active.delete(event.url);
                const complete = event.state === "complete";
                write(
                    complete ? "✔ Downloaded" : "✖ Download failed",
                    `${event.url} · ${event.detail ?? amount(event.received, event.total)}`,
                    complete ? "green" : "red",
                );
                return;
            }
            active.set(event.url, event);
            const now = Date.now();
            if (event.state === "start") {
                updated = now;
                if (rich) render();
                else
                    write(
                        "Downloading",
                        `${event.url} · ${event.detail ?? amount(event.received, event.total)}`,
                    );
            } else if (now - updated >= (rich ? 250 : 1000)) {
                updated = now;
                if (rich) render();
                else write("Progress", summary());
            }
        },
        close,
    };
}

export const terminal = createTerminal();
