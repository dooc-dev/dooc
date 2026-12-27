#!/usr/bin/env node
// CLI entry shared by npx and mise. The manifest defaults to ./dooc.yaml; project paths use its parent directory.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { setDownloadProgressListener } from "../../engine/src/compiler/download-progress.js";
import type { ExtensionSummary } from "../../engine/src/core/extension-package.js";
import { packageVersion, prebuilt } from "./assets.js";
import { checkOptions, commandHelp, helpOptions } from "./cli-help.js";
import { terminal } from "./terminal.js";

process.env.NODE_ENV = prebuilt ? "production" : "development";

const fail = (message: string): never => {
    terminal.close();
    console.error(message);
    process.exit(1);
};

const writeOut = (out: string, data: string | Buffer): void => {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, data);
};

const [command, ...args] = process.argv.slice(2);
const launchBoth = async (args: string[]): Promise<void> => {
    try {
        setDownloadProgressListener(terminal.download);
        const { bothApplicationsCommand } = await import("./application.js");
        await bothApplicationsCommand(args);
    } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
    }
};
if (["editor", "reader", "self", "build", "zip"].includes(command ?? ""))
    setDownloadProgressListener(terminal.download);
switch (command) {
    case "editor":
    case "reader": {
        try {
            if (command === "reader" && args[0] === "embed") {
                const { readerEmbedCommand } = await import("./reader-embed.js");
                await readerEmbedCommand(args.slice(1));
                break;
            }
            const { applicationCommand } = await import("./application.js");
            await applicationCommand(command, args);
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    }
    case "self": {
        try {
            const { positionals, values } = parseArgs({
                args,
                allowPositionals: true,
                options: helpOptions,
            });
            if (values.help || !positionals.length) {
                console.log(commandHelp([command, ...positionals.slice(0, 1)]));
                break;
            }
            if (positionals.length !== 1 || !["update", "docs"].includes(positionals[0] ?? ""))
                throw new Error(commandHelp([command]));
            const { prepareSelfDocs, selfUpdate } = await import("./self.js");
            if (positionals[0] === "update") {
                selfUpdate();
            } else {
                terminal.info("Downloading documentation from GitHub...");
                const { root, dispose } = await prepareSelfDocs();
                process.once("exit", dispose);
                process.once("SIGINT", () => process.exit(130));
                process.once("SIGTERM", () => process.exit(143));
                process.env.DOCS_ROOT = root;
                process.env.DOCS_HMR = "0";
                const { startServer } = await import("./serve.js");
                await startServer("preview", 5179, undefined, { open: true });
            }
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    }
    case "init": {
        const { isManifestFile, MANIFEST_FILE, serializeManifest } = await import(
            "../../engine/src/core/content-metadata.js"
        );
        const defaultFile = resolve(MANIFEST_FILE);
        let file = defaultFile;
        try {
            const { positionals, values } = parseArgs({
                args,
                allowPositionals: true,
                options: helpOptions,
            });
            if (values.help) {
                console.log(commandHelp([command]));
                break;
            }
            if (positionals.length > 1) throw new Error("init accepts at most one path");
            const target = resolve(positionals[0] ?? MANIFEST_FILE);
            file = isManifestFile(basename(target)) ? target : join(target, MANIFEST_FILE);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, serializeManifest([], { format: "document" }), { flag: "wx" });
            const projectArg = file === defaultFile ? "." : `'${file.replaceAll("'", "'\\''")}'`;
            console.log(
                `Created ${file}\nRun dooc editor run ${projectArg} to add your first document.`,
            );
        } catch (error) {
            fail(
                error instanceof Error && "code" in error && error.code === "EEXIST"
                    ? `${file} already exists; nothing was overwritten.`
                    : error instanceof Error
                      ? error.message
                      : String(error),
            );
        }
        break;
    }
    case "plugin": {
        try {
            const { positionals, values } = parseArgs({
                args,
                allowPositionals: true,
                options: helpOptions,
            });
            const [action, value, rootArg, portArg] = positionals;
            if (values.help || !positionals.length) {
                console.log(commandHelp([command, ...positionals.slice(0, 1)]));
                break;
            }
            if (action === "pack" && value && positionals.length <= 3) {
                const { packExtension } = await import("./extension-pack.js");
                const { extensionFile } = await import(
                    "../../engine/src/core/extension-package.js"
                );
                const output = resolve(rootArg ?? `${resolve(value)}.zip`);
                extensionFile(basename(output));
                writeOut(output, await packExtension(resolve(value), output));
                console.log(output);
            } else if (action === "remove" && value && positionals.length <= 3) {
                const { projectRoot } = await import("../../engine/src/compiler/manifest.js");
                const { extensionFile } = await import(
                    "../../engine/src/core/extension-package.js"
                );
                const file = extensionFile(value);
                const { createExtensionManager } = await import("./extensions.js");
                const { createPluginHandler } = await import("./plugins.js");
                const { createLocalPluginStorage } = await import("./plugins/local-storage.js");
                const manager = createExtensionManager(
                    projectRoot(rootArg),
                    createPluginHandler([]),
                    { plugins: [], mocks: {} },
                    createLocalPluginStorage(),
                );
                try {
                    const { items } = (await manager({ action: "list" })) as {
                        items: ExtensionSummary[];
                    };
                    const item = items.find((item) => item.file === file);
                    if (!item) throw new Error(`Plugin not found: ${file}`);
                    await manager({ action: "delete", file, hash: item.hash });
                    console.log(`Removed plugin: ${file}`);
                } finally {
                    manager.dispose();
                }
            } else if (
                (action === "add" || action === "login") &&
                value &&
                positionals.length <= 4
            ) {
                const { extensionFile, MAX_EXTENSION_BYTES } = await import(
                    "../../engine/src/core/extension-package.js"
                );
                const port = Number(portArg ?? 5179);
                if (!Number.isInteger(port) || port < 1024 || port > 65535)
                    throw new Error("Choose a local port between 1024 and 65535");
                const { projectRoot } = await import("../../engine/src/compiler/manifest.js");
                process.env.DOCS_ROOT = projectRoot(rootArg);
                process.env.DOCS_HMR = "1";
                const { startServer } = await import("./serve.js");
                if (action === "add") {
                    const file = extensionFile(basename(value));
                    const data = readFileSync(resolve(value));
                    if (data.length > MAX_EXTENSION_BYTES)
                        throw new Error("Choose a ZIP smaller than 16 MiB");
                    await startServer("edit", port, undefined, {
                        file,
                        data: data.toString("base64"),
                    });
                } else {
                    if (!/^[a-z][a-z0-9-]{0,63}$/.test(value)) throw new Error("Invalid plugin ID");
                    await startServer("edit", port, undefined, { login: value });
                }
            } else throw new Error(commandHelp([command]));
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    }
    case "font": {
        try {
            const { positionals, values } = parseArgs({
                args,
                allowPositionals: true,
                options: helpOptions,
            });
            if (values.help || !positionals.length) {
                console.log(commandHelp([command, ...positionals.slice(0, 1)]));
                break;
            }
            const [action, value, rootArg] = positionals;
            const { projectRoot } = await import("../../engine/src/compiler/manifest.js");
            const { addProjectFont, listProjectFonts, removeProjectFont } = await import(
                "../../engine/src/compiler/fonts.js"
            );
            if (action === "list" && positionals.length <= 2) {
                console.log(JSON.stringify(listProjectFonts(projectRoot(value)), null, 2));
            } else if (action === "add" && value && positionals.length <= 3) {
                console.log(addProjectFont(projectRoot(rootArg), resolve(value)));
            } else if (action === "remove" && value && positionals.length <= 3) {
                removeProjectFont(projectRoot(rootArg), value);
                console.log(`Removed font: ${value}`);
            } else throw new Error(commandHelp([command]));
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    }
    case "diff": {
        try {
            const { diffCommand } = await import("./document-diff-cli.js");
            process.exitCode = await diffCommand(args);
        } catch (error) {
            console.error(error instanceof Error ? error.message : String(error));
            process.exitCode = 2;
        }
        break;
    }
    case "check": {
        let report: import("../../engine/src/compiler/check.js").CheckReport;
        try {
            const { positionals, values } = parseArgs({
                args,
                allowPositionals: true,
                options: checkOptions,
            });
            if (values.help) {
                console.log(commandHelp([command]));
                break;
            }
            if (positionals.length > 1) throw new Error("check accepts at most one dooc.yaml path");
            const { projectRoot } = await import("../../engine/src/compiler/manifest.js");
            const root = projectRoot(positionals[0]);
            const { checkSite } = await import("../../engine/src/compiler/check.js");
            const { prepareDocumentSources } = await import("./remote-manifests.js");
            await prepareDocumentSources(root);
            report = checkSite(root, {
                ...(values.only
                    ? {
                          only: values.only.flatMap((value) =>
                              value.split(","),
                          ) as import("../../engine/src/compiler/check.js").CheckKind[],
                      }
                    : {}),
                ...Object.fromEntries(
                    (["error", "warn", "ignore"] as const).flatMap((level) =>
                        values[level]
                            ? [[level, values[level].flatMap((value) => value.split(","))]]
                            : [],
                    ),
                ),
                allowSharedSvg: values["allow-shared-svg"],
                warningsAsErrors: values["warnings-as-errors"],
            });
        } catch (error) {
            report = {
                schemaVersion: 1,
                root: resolve("."),
                checks: [],
                languages: [],
                themes: [],
                diagnostics: [
                    {
                        check: "config",
                        code: "INVOCATION_INVALID",
                        severity: "error",
                        file: ".",
                        message: error instanceof Error ? error.message : String(error),
                    },
                ],
                summary: { errors: 1, warnings: 0, info: 0 },
                exitCode: 2,
            };
        }
        console.log(JSON.stringify(report, null, 2));
        process.exitCode = report.exitCode;
        break;
    }
    case "export":
        fail(
            "dooc export was removed. Use dooc reader embed --format zip to collect the same source files.",
        );
        break;
    case "build":
    case "zip": {
        try {
            const { readerEmbedCommand } = await import("./reader-embed.js");
            await readerEmbedCommand(args, command);
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    }
    case "editor-collab-server": {
        try {
            const { editorCollabCommand } = await import("./editor-collab-server.js");
            await editorCollabCommand(args);
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    }
    case "relay": {
        try {
            const { relayCommand } = await import("./mcp-relay.js");
            await relayCommand(args);
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    }
    case "mcp":
        try {
            const { positionals, values } = parseArgs({
                args,
                allowPositionals: true,
                options: helpOptions,
            });
            if (values.help) {
                console.log(commandHelp([command]));
                break;
            }
            if (positionals.length > 1) throw new Error("mcp accepts at most one path");
            const { applicationCommand } = await import("./application.js");
            const { readBundledSkills } = await import("./bundled-skills.js");
            await applicationCommand(
                "editor",
                ["run", "--mcp-transport", "stdio", "--", ...positionals],
                "cli",
                {},
                readBundledSkills(),
            );
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    case "--version":
    case "-v":
        console.log(packageVersion);
        break;
    case undefined:
        await launchBoth([]);
        break;
    case "help":
    case "--help":
    case "-h":
        try {
            console.log(
                commandHelp(
                    command === "help" && ["--help", "-h"].includes(args[0] ?? "")
                        ? ["help"]
                        : args,
                ),
            );
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
        break;
    default:
        // Keep a mistyped command from starting servers.
        if (/^-|^file:|[\\/]|^\.{1,2}$|\.yaml$/i.test(command) || existsSync(resolve(command))) {
            await launchBoth([command, ...args]);
            break;
        }
        fail(`unknown command: ${command}\nRun dooc help to list available commands.`);
}
