import {
    completeFilePaths,
    filesSnapshot,
    projectFilePath,
    updateFiles,
    uploadFile,
} from "../../engine/src/compiler/files.js";
import { createHash, open, statSync } from "../../engine/src/compiler/host.js";
import { projectIcon } from "../../engine/src/compiler/icons.js";

export const fileOperation = async (root: string, input: Record<string, unknown>) => {
    switch (input.action) {
        case "read":
            return filesSnapshot(root);
        case "complete":
            return completeFilePaths(root, input.prefix, input.includeIgnoreFiles === true);
        case "hashes": {
            if (!Array.isArray(input.paths)) throw new Error("Expected file paths");
            const hashes: Record<string, string> = Object.create(null);
            const buffer = new Uint8Array(256 * 1024);
            for (const file of new Set(input.paths)) {
                if (typeof file !== "string") throw new Error("Expected a file path");
                const path = projectFilePath(root, file);
                if (!statSync(path).isFile()) throw new Error("Expected a regular file");
                const handle = await open(path, "r");
                try {
                    if (!(await handle.stat()).isFile()) throw new Error("Expected a regular file");
                    const digest = createHash("sha256");
                    for (;;) {
                        const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
                        if (!bytesRead) break;
                        digest.update(buffer.subarray(0, bytesRead));
                    }
                    hashes[file] = digest.digest("hex");
                } finally {
                    await handle.close();
                }
            }
            return hashes;
        }
        case "icon-preview":
            return `data:image/svg+xml;base64,${Buffer.from(projectIcon(root, input.file)).toString("base64")}`;
        case "upload":
            return uploadFile(root, input);
        default:
            return updateFiles(root, input);
    }
};
