import { brotliDecompressSync } from "node:zlib";

// These are private, build-generated scripts. Keep their public URLs and
// split-module names intact while sharing repeated source in the distribution.
export function readerAssets(read: (name: string) => Buffer) {
    const groups = new Map<string, Map<string, Buffer>>();
    function group(file: string) {
        const cached = groups.get(file);
        if (cached) return cached;
        const bytes = brotliDecompressSync(read(file));
        const header = bytes.indexOf(10);
        if (header < 0) throw new Error(`Invalid asset index in ${file}`);
        const entries: [string, number][] = JSON.parse(bytes.toString("utf8", 0, header));
        const files = new Map<string, Buffer>();
        let offset = header + 1;
        for (const [name, length] of entries) {
            if (!Number.isSafeInteger(length) || length < 0 || files.has(name))
                throw new Error(`Invalid asset in ${file}`);
            files.set(name, bytes.subarray(offset, offset + length));
            offset += length;
        }
        if (offset !== bytes.length) throw new Error(`Incomplete assets in ${file}`);
        groups.set(file, files);
        return files;
    }
    return {
        readGraphAssets: () => new Map(group("graph.br")),
        readReaderAsset(name: string) {
            if (name === "scalar.js") return brotliDecompressSync(read("scalar.br"));
            if (name.startsWith("graph/")) {
                const script = group("graph.br").get(name.slice(6));
                if (!script) throw new Error(`Unknown graph module ${name}`);
                return script;
            }
            if (
                name.endsWith(".global.js") &&
                !["client.global.js", "flow.global.js", "workspace-worker.global.js"].includes(name)
            ) {
                const script = group("ui.br").get(name);
                if (!script) throw new Error(`Unknown UI module ${name}`);
                return script;
            }
            return read(name);
        },
    };
}
