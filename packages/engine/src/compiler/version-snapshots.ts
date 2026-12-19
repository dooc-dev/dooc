import { existsSync, join, randomUUID, rmSync } from "./host.js";
import { forgetManifests } from "./manifest.js";

export const removeSnapshot = (path: string) => {
    if (!existsSync(path)) return;
    forgetManifests(path);
    rmSync(path, { recursive: true, force: true });
};

/** Scans own short-lived copies. Open versions live until the catalog closes. */
export const createVersionSnapshots = (
    createFolder: () => string,
    extract: (revision: string, destination: string) => Promise<string | undefined>,
) => {
    let folder: string | undefined;
    let active = 0;
    let closed = false;
    const opened = new Map<string, Promise<string>>();
    const checkOpen = () => {
        if (closed) throw new Error("Document version catalog is closed");
    };
    const close = () => {
        closed = true;
        opened.clear();
        // A pending extraction can recreate files after a premature removal.
        if (!active && folder) {
            removeSnapshot(folder);
            folder = undefined;
        }
    };
    const use = async <T>(read: (folder: string) => Promise<T>): Promise<T> => {
        checkOpen();
        active++;
        try {
            folder ??= createFolder();
            const result = await read(folder);
            checkOpen();
            return result;
        } finally {
            active--;
            if (closed && !active) close();
        }
    };
    return {
        close,
        openCommit: (revision: string) =>
            use(async (folder) => {
                let task = opened.get(revision);
                if (!task) {
                    const path = join(folder, randomUUID());
                    task = extract(revision, path)
                        .then((snapshot) => {
                            if (!snapshot) throw new Error("Document version is not available");
                            return snapshot;
                        })
                        .catch((error) => {
                            opened.delete(revision);
                            removeSnapshot(path);
                            throw error;
                        });
                    opened.set(revision, task);
                }
                return task;
            }),
        scan: <T>(revision: string, read: (snapshot: string) => Promise<T>) =>
            use(async (folder) => {
                const path = join(folder, randomUUID());
                try {
                    const snapshot = await extract(revision, path);
                    if (snapshot) return await read(snapshot);
                } finally {
                    removeSnapshot(path);
                }
            }),
        currentFolder: (version: string) => {
            checkOpen();
            folder ??= createFolder();
            return join(folder, `current-${version}`);
        },
    };
};
