export interface FileLayout {
    defaultLayout: boolean;
    uploadDirectory?: string;
    documents: Record<string, string>;
    icons?: Record<string, string>;
}

export const MAX_FILE_UPLOAD_BYTES = 64 * 1024 * 1024;

/** Files that dooc runs or takes commands from. Editing documents must never change them. */
export const isExecutableConfig = (path: string): boolean =>
    /(?:^|\/)(?:docs\.config\.mjs|\.dooc\/(?:editor-tools|plugins)(?:\/.*)?)$/i.test(
        path.replaceAll("\\", "/").replace(/\/(?:\.?\/)+/g, "/"),
    );

/** Installed packages and interpreter caches are outside automatic project discovery. */
export const isDependencyDirectory = (name: string): boolean =>
    name === "node_modules" || name === "__pycache__";

export const manifestDirectory = (origin?: string): string =>
    origin?.slice(0, origin.lastIndexOf("/") + 1) ?? "";

export const localFile = (value: unknown): value is string =>
    typeof value === "string" &&
    value.length > 0 &&
    !/[\\:?#]/.test(value) &&
    [...value].every((char) => char.charCodeAt(0) >= 32) &&
    value.split("/").every((part) => !!part && !part.startsWith("."));

/** Accept ignore dotfiles without opening private folders or other hidden files to exports. */
export const isIgnoreFile = (value: unknown): value is string =>
    typeof value === "string" &&
    !!value.trim() &&
    localFile(value.replace(/(^|\/)\.(?=[^/]*ignore[^/]*$)/i, "$1")) &&
    !value.split("/").some(isDependencyDirectory);

export const isSkillFile = (value: unknown): value is string =>
    typeof value === "string" &&
    value.endsWith("/SKILL.md") &&
    localFile(value.replace(/(^|\/)\.agents\//g, "$1agents/"));

export const isDocumentFileName = (value: unknown): value is string =>
    localFile(value) && !value.includes("/") && value.endsWith(".md");

export const suggestDocFileName = (title: string): string => {
    const name = [...title]
        .filter((char) => char.charCodeAt(0) >= 32)
        .join("")
        .replace(/[\\/:?#]+/g, "-")
        .trim()
        .replace(/^\.+/, "");
    return name ? (name.endsWith(".md") ? name : `${name}.md`) : "";
};

export const fileExtension = (file: string): string => {
    const name = file.split("/").pop() ?? file;
    return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "other";
};

export const defaultFilePath = (file: string): string =>
    `files/${fileExtension(file)}/${file.split("/").pop()}`;

/** Internal keys are derived from the complete path, never authored in the manifest. */
export const fileDocumentId = (file: string): string =>
    `file-${Array.from(new TextEncoder().encode(file), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;

export const docFile = (id: string, layout?: FileLayout): string =>
    layout && Object.hasOwn(layout.documents, id)
        ? (layout.documents[id] as string)
        : `content/${id}.md`;

export const parseFileLayout = (value: unknown): FileLayout => {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("files must be an object");
    const v = value as Record<string, unknown>;
    // Accept the retired order field when opening older manifests, without retaining it.
    if (
        Object.keys(v).some(
            (key) =>
                !["defaultLayout", "uploadDirectory", "documents", "order", "icons"].includes(key),
        ) ||
        (v.defaultLayout !== undefined && typeof v.defaultLayout !== "boolean")
    )
        throw new Error("Invalid file layout");
    if (
        v.uploadDirectory !== undefined &&
        !localFile(v.uploadDirectory) &&
        v.uploadDirectory !== "."
    )
        throw new Error("Expected a relative upload directory");
    const documents = v.documents ?? {};
    const icons = v.icons;
    if (
        icons !== undefined &&
        (!icons ||
            typeof icons !== "object" ||
            Array.isArray(icons) ||
            Object.entries(icons).some(
                ([id, file]) =>
                    !/^[a-z0-9][a-z0-9-]*$/.test(id) || !localFile(file) || !file.endsWith(".svg"),
            ))
    )
        throw new Error("Invalid icon paths");
    if (
        !documents ||
        typeof documents !== "object" ||
        Array.isArray(documents) ||
        Object.entries(documents).some(
            ([id, file]) =>
                !/^[a-z0-9][a-z0-9-]*$/.test(id) || !localFile(file) || !file.endsWith(".md"),
        ) ||
        new Set(Object.values(documents)).size !== Object.keys(documents).length
    )
        throw new Error("Invalid file paths");
    return {
        defaultLayout: v.defaultLayout !== false,
        ...(typeof v.uploadDirectory === "string" ? { uploadDirectory: v.uploadDirectory } : {}),
        documents: documents as Record<string, string>,
        ...(icons ? { icons: icons as Record<string, string> } : {}),
    };
};

export const docIconFile = (id: string, layout?: FileLayout): string =>
    layout?.icons && Object.hasOwn(layout.icons, id)
        ? (layout.icons[id] as string)
        : `icons/${layout?.documents[id] && fileDocumentId(layout.documents[id] as string) === id ? layout.documents[id] : id}.svg`;
