import { inflateRawSync } from "node:zlib";
import { extensionDirectory } from "../../engine/src/core/extension-directory.js";

export type Viewer = [offset: number, compressed: number, length: number];

// The installer needs the byte-exact release ZIP. Its viewer.js can also
// supply the normal module URL when both representations are identical.
export function packedViewers(files: ReadonlyMap<string, Buffer>) {
    const viewers = new Map<string, Viewer>();
    for (const [path, zip] of files) {
        if (!/^(?:assets\/)?viewers\/[\w-]+\.zip$/.test(path)) continue;
        const js = files.get(`${path.slice(0, -4)}.js`);
        if (!js) continue;
        const entry = extensionDirectory(zip).find(
            ({ nameAt, length }) => zip.toString("utf8", nameAt, nameAt + length) === "viewer.js",
        );
        if (!entry || entry.method !== 8 || entry.size !== js.length) continue;
        const { start, compressed, size } = entry;
        if (
            inflateRawSync(zip.subarray(start, start + compressed), {
                maxOutputLength: size,
            }).equals(js)
        )
            viewers.set(path, [start, compressed, size]);
    }
    return viewers;
}
