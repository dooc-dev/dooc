import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { projectRoot } from "../../engine/src/compiler/manifest.js";
import { outputFile, writeBuildOutput } from "./build-output.js";
import {
    buildOptions,
    checkOptionScope,
    commandHelp,
    embedOptions,
    zipOptions,
} from "./cli-help.js";

export async function readerEmbedCommand(args: string[], alias?: "build" | "zip"): Promise<void> {
    const { positionals, values } = parseArgs({
        args,
        allowPositionals: true,
        options: embedOptions,
    });
    const { format: selected, ...options } = values;
    if (alias)
        checkOptionScope(values, alias === "zip" ? zipOptions : buildOptions, `dooc ${alias}`);
    if (values.help) {
        console.log(commandHelp(["reader", "embed"]));
        return;
    }
    const format = alias === "zip" ? "zip" : (selected ?? "html");
    if (format !== "html" && format !== "zip") throw new Error("--format must be html or zip");
    if (format === "zip") checkOptionScope(options, zipOptions, "dooc reader embed --format zip");
    const [rootArg, outArg] = positionals;
    if (alias && ["html", "zip", "github"].includes(rootArg ?? ""))
        throw new Error("Use dooc reader embed [dooc.yaml] [out-dir] --format html|zip");
    if (positionals.length > 2)
        throw new Error(
            `${alias ?? "reader embed"} accepts a dooc.yaml path and an output directory`,
        );
    // Remote content is left alone unless the artifact cannot work without a snapshot.
    const urlPreview = values["url-preview"] ?? (values.mode === "static" ? "embed" : "network");
    if (urlPreview !== "embed" && urlPreview !== "network")
        throw new Error("--url-preview must be network | embed");
    const root = projectRoot(rootArg);
    const out = outputFile(root, format, outArg && resolve(outArg));
    if (format === "zip" && urlPreview === "network") {
        if (values["reader-plugins"] !== undefined)
            throw new Error("--reader-plugins requires --url-preview embed for a source ZIP");
        const { exportBundle } = await import("../../engine/src/compiler/export.js");
        const { prepareDocumentSources } = await import("./remote-manifests.js");
        await prepareDocumentSources(root);
        writeBuildOutput(out, { data: exportBundle(root) });
        console.log(out);
        return;
    }
    const { buildBundle } = await import("./build.js");
    const bundle = await buildBundle(root, {
        format,
        urlPreview,
        mode: values.mode as "static" | "live" | undefined,
        pluginModule: values["reader-plugins"],
        sourceUrl: values["source-url"],
        viewers: values.viewers as "standard" | "minimum" | undefined,
        download: values.download as "easy" | "normal" | "block" | undefined,
        split: values.split,
        compress: values.compress,
        maxFileSize: values["max-file-size"],
        maxBuildSize: values["max-build-size"],
        warningsAsErrors: values["warnings-as-errors"],
    });
    writeBuildOutput(out, bundle);
    bundle.commitVersion?.();
    for (const warning of bundle.warnings ?? []) console.warn(`Warning: ${warning}`);
    console.log(
        `${out} — ${bundle.docs} docs${bundle.version ? `, version ${bundle.version}` : ""}${bundle.files ? `, ${bundle.files.size + 1} files, ${bundle.bytes} bytes` : ""} (url-preview=${urlPreview})`,
    );
}
