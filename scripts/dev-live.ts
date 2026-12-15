import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
    copyDocsWorkspace,
    createDevWorkspace,
    isolatedGitEnv,
    watchDevWorkspace,
} from "./dev-workspace.js";

const [
    task = "docs",
    port = task === "reader" ? "2001" : "2000",
    readerPort = String(Number(port) + 1),
] = process.argv.slice(2);
const paired = task === "docs" || task === "tmp";
if ((!paired && task !== "editor" && task !== "reader") || process.argv.length > (paired ? 5 : 4))
    throw new Error("Expected docs, tmp, editor or reader followed by its ports");
const applications = paired
    ? [
          { product: "editor", port },
          { product: "reader", port: readerPort },
      ]
    : [{ product: task, port }];
if (
    applications.some(({ port }) => !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
)
    throw new Error("Choose ports between 1 and 65535");
if (new Set(applications.map(({ port }) => Number(port))).size !== applications.length)
    throw new Error("Editor and reader need different ports");

const repository = fileURLToPath(new URL("../", import.meta.url));
let root = repository;
let closePlayground: (() => void) | undefined;
if (task === "tmp") {
    const temporary = mkdtempSync(join(tmpdir(), "dooc-docs-"));
    process.once("exit", () => rmSync(temporary, { recursive: true, force: true }));
    copyDocsWorkspace(repository, temporary);
    root = temporary;
} else if (!paired) {
    root = join(repository, "build/dev", task);
    const testPage = readFileSync(new URL("./fixtures/iframe.html", import.meta.url));
    const testServer = createServer((_req, res) => {
        res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
        });
        res.end(testPage);
    });
    await new Promise<void>((resolve, reject) => {
        testServer.once("error", reject).listen(0, "127.0.0.1", resolve);
    });
    testServer.unref();
    const testPageUrl = `http://127.0.0.1:${(testServer.address() as AddressInfo).port}/`;
    createDevWorkspace(root, testPageUrl);
    const watcher = watchDevWorkspace(root, testPageUrl);
    closePlayground = () => {
        watcher.close();
        testServer.close();
    };
}
const env = {
    ...(task === "tmp" ? isolatedGitEnv() : process.env),
    DOOC_USER_DIR: join(root, ".dooc/user"),
};
const watchArgs = [
    createRequire(import.meta.url).resolve("tsx/cli"),
    "watch",
    "--clear-screen=false",
    "--include",
    "./packages/frontend/src/**",
    "--include",
    "./packages/workspace/src/**",
];
const servers = applications.map(({ product, port }) => {
    const watchSource = task !== "docs" || product !== "editor";
    return spawn(
        process.execPath,
        [
            ...(watchSource ? watchArgs : ["--import", "tsx"]),
            "scripts/dev-server.ts",
            product,
            root,
            port,
            ...(task === "tmp" ? ["--only", "web-mcp,mcp"] : []),
        ],
        {
            cwd: repository,
            stdio: "inherit",
            env: watchSource ? env : { ...env, DOOC_WATCH_SOURCE: "0" },
        },
    );
});
let stopping = false;
const stop = (signal: NodeJS.Signals = "SIGTERM") => {
    if (stopping) return;
    stopping = true;
    closePlayground?.();
    const forward = () => {
        for (const server of servers)
            if (server.exitCode === null && server.signalCode === null) server.kill(signal);
    };
    // Ctrl+C already reaches the foreground watchers. A second signal forces tsx to abort.
    if (signal === "SIGINT") setTimeout(forward, 300).unref();
    else forward();
};
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop(signal));
for (const server of servers) {
    server.on("error", (error) => {
        console.error(error);
        process.exitCode = 1;
        stop();
    });
    server.on("exit", (code, signal) => {
        process.exitCode ||= code ?? (signal === "SIGINT" ? 130 : signal ? 1 : 0);
        stop();
    });
}
