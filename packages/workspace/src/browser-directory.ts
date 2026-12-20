export const parentDirectory = async (
    root: FileSystemDirectoryHandle,
    path: string,
    create: boolean,
) => {
    const parts = path.split("/");
    if (parts.some((part) => !part || part === "." || part === ".." || /[\\\0]/.test(part)))
        throw new Error("Invalid storage path");
    const name = parts.pop();
    if (!name) throw new Error("Invalid storage path");
    let parent = root;
    for (const part of parts) parent = await parent.getDirectoryHandle(part, { create });
    return { parent, name };
};

/** Resolve the path again after atomic replacements without reading the file's bytes. */
export const browserFileStamp = async (root: FileSystemDirectoryHandle, path: string) => {
    const { parent, name } = await parentDirectory(root, path, false);
    const { lastModified, size } = await (await parent.getFileHandle(name)).getFile();
    return `${lastModified}:${size}`;
};
