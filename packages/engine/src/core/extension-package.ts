import { extensionCrc, extensionDirectory, invalid } from "./extension-directory.js";
import { normalizePreviewDomain } from "./previewers.js";

export { extensionCrc, MAX_EXTENSION_BYTES, MAX_EXTENSION_FILES } from "./extension-directory.js";

export interface ExtensionFile {
    name: string;
    data: Uint8Array;
}
/** An alternate view of some formats. The viewer itself decides which contents it accepts. */
export interface InlineView {
    label: string;
    formats: string[];
    /** SVG data URL, painted in the surrounding text color. */
    icon?: string;
}
export interface ExtensionPackage {
    name: string;
    version: string;
    main: string;
    fileViewer?: true;
    inline?: InlineView;
    domains?: string[];
    icon?: { light: string; dark?: string };
    files: ExtensionFile[];
}
export interface ExtensionSummary {
    file: string;
    name: string;
    version: string;
    hash: string;
    size: number;
    enabled: boolean;
    plugins: string[];
    icon?: ExtensionPackage["icon"];
    error?: string;
    readonly?: boolean;
}
export const extensionFile = (value: unknown): string => {
    if (typeof value !== "string" || !/^[\w][\w. -]{0,119}\.zip$/.test(value))
        throw new Error("Choose a plugin ZIP file");
    return value;
};
export const extensionPath = (value: string): boolean =>
    !!value &&
    value.length <= 240 &&
    !/[\\:]/.test(value) &&
    [...value].every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127) &&
    value
        .split("/")
        .every(
            (part) =>
                !!part &&
                part !== "." &&
                part !== ".." &&
                !part.endsWith(".") &&
                !part.endsWith(" "),
        );
const svgAsset = (files: ExtensionFile[], name: unknown, field: string): string => {
    const asset = files.find((file) => file.name === name);
    if (
        typeof name !== "string" ||
        !extensionPath(name) ||
        !name.endsWith(".svg") ||
        !asset?.data.length ||
        asset.data.length > 65536
    )
        throw new Error(`${field} must reference an SVG asset up to 64 KiB`);
    return `data:image/svg+xml;base64,${btoa(Array.from(asset.data, (byte) => String.fromCharCode(byte)).join(""))}`;
};
const inlineView = (value: unknown, files: ExtensionFile[]): InlineView => {
    const { label, formats, icon } = (value ?? {}) as Record<string, unknown>;
    if (typeof label !== "string" || !label.trim() || label.length > 80)
        throw new Error("dooc.inline needs a label");
    if (
        !Array.isArray(formats) ||
        !formats.length ||
        formats.some((name) => typeof name !== "string" || !/^[a-z0-9][a-z0-9_+#-]*$/.test(name))
    )
        throw new Error("dooc.inline needs lowercase formats without a dot");
    return {
        label,
        formats,
        ...(icon === undefined ? {} : { icon: svgAsset(files, icon, "dooc.inline icon") }),
    };
};
const viewerDomains = (value: unknown): string[] => {
    if (!Array.isArray(value) || value.some((domain) => typeof domain !== "string"))
        throw new Error("dooc.domains must be a list of domains");
    return [...new Set(value.map(normalizePreviewDomain))];
};
export const extensionManifest = (files: ExtensionFile[]): ExtensionPackage => {
    const entry = files.find((file) => file.name === "package.json");
    if (!entry || entry.data.length > 65536)
        throw new Error("The ZIP needs package.json at its root");
    const manifest = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(entry.data));
    if (
        !manifest ||
        typeof manifest.name !== "string" ||
        !/^(?:@[\w.-]+\/)?[\w.-]{1,100}$/.test(manifest.name) ||
        typeof manifest.version !== "string" ||
        !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(manifest.version) ||
        manifest.type !== "module" ||
        typeof manifest.main !== "string" ||
        !extensionPath(manifest.main) ||
        !/\.m?js$/.test(manifest.main) ||
        !files.some((file) => file.name === manifest.main)
    )
        throw new Error(
            "package.json needs name, version, type: module and a bundled JavaScript main",
        );
    if (manifest.dependencies && Object.keys(manifest.dependencies).length)
        throw new Error("Bundle dependencies into the JavaScript entry before packaging");
    if (manifest.dooc?.fileViewer !== undefined && manifest.dooc.fileViewer !== true)
        throw new Error("dooc.fileViewer must be true for browser viewer packages");
    if (!manifest.dooc?.fileViewer && (manifest.dooc?.inline || manifest.dooc?.domains))
        throw new Error("dooc.inline and dooc.domains require dooc.fileViewer");
    let icon: ExtensionPackage["icon"];
    if (manifest.icon !== undefined)
        icon = { light: svgAsset(files, manifest.icon, "package.json icon") };
    return {
        name: manifest.name,
        version: manifest.version,
        main: manifest.main,
        files,
        icon,
        ...(manifest.dooc?.fileViewer
            ? {
                  fileViewer: true as const,
                  inline:
                      manifest.dooc.inline === undefined
                          ? undefined
                          : inlineView(manifest.dooc.inline, files),
                  domains: viewerDomains(manifest.dooc.domains ?? []),
              }
            : {}),
    };
};

/** Read bounded, single-disk ZIPs without extracting paths supplied by the archive. */
export const readExtensionZip = async (
    bytes: Uint8Array,
    inflate: (data: Uint8Array, size: number) => Promise<Uint8Array>,
): Promise<ExtensionPackage> => {
    const files: ExtensionFile[] = [];
    const names = new Set<string>();
    const paths = new Set<string>();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for (const entry of extensionDirectory(bytes)) {
        const { nameAt, length, localAt, localName, start, compressed, size, method, type, crc } =
            entry;
        const name = decoder.decode(bytes.subarray(nameAt, nameAt + length));
        const folder = name.endsWith("/");
        const path = folder ? name.slice(0, -1) : name;
        const key = path.normalize("NFC").toLowerCase();
        if (
            !extensionPath(path) ||
            names.has(key) ||
            (folder && size !== 0) ||
            (!folder && type === 0x4000)
        )
            throw invalid();
        names.add(key);
        if (decoder.decode(bytes.subarray(localAt, localAt + localName)) !== name) throw invalid();
        const input = bytes.subarray(start, start + compressed);
        const data = method === 0 ? input.slice() : await inflate(input, size);
        if (data.length !== size || extensionCrc(data) !== crc) throw invalid();
        if (!folder) {
            files.push({ name, data });
            paths.add(key);
        }
    }
    for (const path of paths)
        for (let slash = path.indexOf("/"); slash >= 0; slash = path.indexOf("/", slash + 1))
            if (paths.has(path.slice(0, slash))) throw invalid();
    return extensionManifest(files);
};
