import { createHash } from "node:crypto";
import type { FileViewerManifest, FileViewerRelease } from "../../../plugins/src/index.js";
import { zip } from "../../engine/src/compiler/zip.js";

export const packFileViewer = (name: string, version: string, js: Buffer) => {
    const manifest: FileViewerManifest = {
        name,
        version,
        type: "module",
        main: "viewer.js",
        dooc: { fileViewer: true },
    };
    const bytes = zip([
        { name: "package.json", data: Buffer.from(JSON.stringify(manifest)) },
        { name: manifest.main, data: js },
    ]);
    const release: FileViewerRelease = {
        name,
        version,
        url: `./${name}.zip`,
        sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    return { bytes, release };
};
