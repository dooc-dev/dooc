import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { localFile, MAX_FILE_UPLOAD_BYTES } from "../../engine/src/core/files.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceConnection, workspaceId } from "../../workspace/src/connection.js";
import { showDialog, showNotice } from "./edit-dialog.js";
import { fileIcon } from "./file-icons.js";
import { titledField } from "./form-controls.js";
import { t } from "./i18n.js";

export type FileItem = File | string;
export type FileSnapshot = {
    files: { path: string; size: number; extension: string }[];
    layout: { uploadDirectory?: string };
    documents: Record<string, string>;
    revision: string;
};

export const itemName = (item: FileItem): string =>
    typeof item === "string" ? (item.split("/").at(-1) as string) : item.name;

export const MARKDOWN_EXTENSION = /\.(?:md|markdown)$/i;
export const MARKDOWN_DRAG_TYPE = "application/x-dooc-markdown";

/** Document sources use .md in the manifest. Keep the device file's bytes intact. */
export const markdownSource = (item: FileItem): FileItem => {
    if (
        typeof item === "string" ||
        item.name.endsWith(".md") ||
        !MARKDOWN_EXTENSION.test(item.name)
    )
        return item;
    return new File([item], item.name.replace(MARKDOWN_EXTENSION, ".md"), {
        type: item.type,
        lastModified: item.lastModified,
    });
};

export const hasFileItems = (event: DragEvent): boolean =>
    !!event.dataTransfer?.types.some(
        (type) => type === "Files" || type === "application/x-dooc-files",
    );

export const droppedFiles = (event: DragEvent, workspace = workspaceId()): FileItem[] => {
    const data = event.dataTransfer;
    if (!data) return [];
    if (data.types.includes("application/x-dooc-files")) {
        if (data.getData("application/x-dooc-workspace") !== workspace)
            throw new Error(t("Choose files from this workspace"));
        const paths: unknown = JSON.parse(data.getData("application/x-dooc-files"));
        if (!Array.isArray(paths) || !paths.every(localFile))
            throw new Error(t("Invalid file path"));
        return paths;
    }
    if ([...data.items].some((item) => item.webkitGetAsEntry?.()?.isDirectory))
        throw new Error(t("Choose files inside the folder"));
    return [...data.files];
};

const readSnapshot = (id: string) =>
    pageWorkspace(id).request<FileSnapshot>("files", { action: "read" });

let directorySequence = 0;
const directoryForm = (snapshot: FileSnapshot, initial: string, workspace: string) => {
    const form = document.createElement("form");
    form.className = "dialog-fields";
    const input = document.createElement("input");
    input.value = initial;
    input.placeholder = t("Project root");
    input.autocomplete = "off";
    input.spellcheck = false;
    const list = document.createElement("datalist");
    list.id = `upload-folders-${++directorySequence}`;
    input.setAttribute("list", list.id);
    const folders = new Set<string>();
    for (const { path } of snapshot.files) {
        for (let slash = path.indexOf("/"); slash >= 0; slash = path.indexOf("/", slash + 1))
            folders.add(path.slice(0, slash));
    }
    const suggest = () =>
        list.replaceChildren(...[...folders].sort().map((path) => new Option(path, path)));
    suggest();
    const complete = async () => {
        const prefix = input.value.trim();
        try {
            const paths = await pageWorkspace(workspace).request<string[]>("files", {
                action: "complete",
                prefix,
            });
            if (input.value.trim() !== prefix) return;
            for (const path of paths) if (path.endsWith("/")) folders.add(path.slice(0, -1));
            suggest();
        } catch {
            /* Typed paths are validated on submission. */
        }
    };
    input.onfocus = complete;
    input.oninput = () => {
        input.setCustomValidity("");
        void complete();
    };
    form.append(titledField(t("Destination folder"), input), list);
    form.onsubmit = (event) => {
        event.preventDefault();
        form.closest("dialog")
            ?.querySelector<HTMLButtonElement>(".dialog-actions button:last-child")
            ?.click();
    };
    const directory = () => {
        const value = input.value.trim().replace(/\/+$/, "");
        return value === "." ? "" : value;
    };
    const valid = () => {
        const value = directory();
        input.setCustomValidity(
            !input.value.trim().startsWith("/") && (!value || localFile(value))
                ? ""
                : t("Enter a relative folder path"),
        );
        return form.reportValidity();
    };
    return { form, input, list, directory, valid };
};

export const registerDirectory = async (id: string): Promise<void> => {
    const snapshot = await readSnapshot(id);
    const field = directoryForm(snapshot, snapshot.layout.uploadDirectory ?? "", id);
    const action = await showDialog(t("Default upload folder"), field.form, [
        { value: "", label: t("Cancel") },
        { value: "save", label: t("Save"), valid: field.valid },
    ]);
    if (action !== "save") return;
    await pageWorkspace(id).request("files", {
        action: "directory",
        directory: field.directory(),
        revision: snapshot.revision,
    });
    document.dispatchEvent(new Event("docs:files-changed"));
};

type Placement = { item: FileItem; matches: string[]; path?: string; directory?: HTMLInputElement };

export const placeFiles = async (
    items: FileItem[],
    id: string,
    options: {
        directory?: string;
        review?: "always" | "new" | "ambiguous";
        within?: string;
        /** Copy again when the only identical files are outside `within`. */
        copy?: boolean;
        progress?: (count: number) => void;
    } = {},
): Promise<{ paths: string[]; documents: Record<string, string> } | undefined> => {
    if (
        !items.length ||
        workspaceConnection(id)?.readOnly ||
        document.body.dataset.versionReadOnly === "true"
    )
        return;
    const workspace = pageWorkspace(id);
    const snapshot = await readSnapshot(id);
    const within = options.within ?? "";
    const entries: Placement[] = items.map((item) => {
        if (typeof item === "string") {
            if (!snapshot.files.some((file) => file.path === item))
                throw new Error(t("Choose files inside the folder"));
            if (!item.startsWith(within))
                throw new Error(t("Choose a file inside the document’s manifest folder"));
            return { item, matches: [item], path: item };
        }
        const matches = snapshot.files
            .filter((file) => file.size === item.size && itemName(file.path) === item.name)
            .map((file) => file.path);
        return { item, matches };
    });
    const candidates = [
        ...new Set(
            entries.flatMap((entry) => (typeof entry.item === "string" ? [] : entry.matches)),
        ),
    ];
    if (candidates.length) {
        const hashes = await workspace.request<Record<string, string>>("files", {
            action: "hashes",
            paths: candidates,
        });
        for (const entry of entries) {
            if (typeof entry.item === "string" || !entry.matches.length) continue;
            const digest = sha256.create();
            const reader = entry.item.stream().getReader();
            for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
                digest.update(chunk.value);
            const hash = bytesToHex(digest.digest());
            entry.matches = entry.matches.filter((path) => hashes[path] === hash);
            if (
                !options.copy &&
                entry.matches.length &&
                !entry.matches.some((path) => path.startsWith(within))
            )
                throw new Error(t("Choose a file inside the document’s manifest folder"));
            entry.matches = entry.matches.filter((path) => path.startsWith(within));
            if (entry.matches.length === 1) entry.path = entry.matches[0];
        }
    }
    if (options.review !== "always" && entries.every((entry) => entry.path))
        return {
            paths: entries.map((entry) => entry.path as string),
            documents: snapshot.documents,
        };
    for (const { item, matches } of entries)
        if (!matches.length && item instanceof File && item.size > MAX_FILE_UPLOAD_BYTES)
            throw new Error(`${item.name}: ${t("File exceeds 64 MiB")}`);
    const preferred = options.directory ?? snapshot.layout.uploadDirectory ?? "";
    const initial = preferred.startsWith(within) ? preferred : within.replace(/\/$/, "");
    const needsReview =
        options.review !== "ambiguous" || entries.some((entry) => entry.matches.length > 1);
    const directory = needsReview
        ? await reviewFilePlacement(entries, snapshot, id, initial, within)
        : initial;
    if (directory === undefined) return;
    const paths: string[] = [];
    const errors: string[] = [];
    for (const [index, entry] of entries.entries()) {
        try {
            if (entry.path) paths.push(entry.path);
            else if (entry.item instanceof File) {
                const file = entry.item;
                const data = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
                    reader.onerror = () => reject(reader.error);
                    reader.readAsDataURL(file);
                });
                const result = await workspace.request<{ file: string }>("files", {
                    action: "upload",
                    name: file.name,
                    data,
                    directory: entry.directory?.value.trim().replace(/\/+$/, "") || directory,
                });
                paths.push(result.file);
            }
        } catch (error) {
            errors.push(
                `${itemName(entry.item)}: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
        options.progress?.(index + 1);
    }
    if (errors.length) await showNotice(errors.join("\n"));
    return { paths, documents: snapshot.documents };
};

async function reviewFilePlacement(
    entries: Placement[],
    snapshot: FileSnapshot,
    id: string,
    initial: string,
    within: string,
): Promise<string | undefined> {
    const fresh = entries.filter((entry) => !entry.matches.length);
    const field = directoryForm(snapshot, initial, id);
    if (!fresh.length) field.form.querySelector("label")?.remove();
    const list = document.createElement("ul");
    list.className = "file-placement-list";
    for (const entry of entries) {
        const row = document.createElement("li");
        const symbol = document.createElement("span");
        symbol.innerHTML = fileIcon(itemName(entry.item));
        const name = document.createElement("strong");
        name.textContent = itemName(entry.item);
        row.append(symbol, name);
        if (entry.matches.length > 1) {
            const select = document.createElement("select");
            select.setAttribute(
                "aria-label",
                t("Use existing path for {name}", { name: name.textContent }),
            );
            select.required = true;
            select.add(new Option(t("Choose an existing path"), ""));
            for (const path of entry.matches) select.add(new Option(path, path));
            select.onchange = () => {
                entry.path = select.value;
            };
            row.append(titledField(t("File path"), select));
        } else if (entry.path) {
            const path = document.createElement("small");
            path.textContent = t("Use existing · {path}", { path: entry.path });
            row.append(path);
        } else if (fresh.length > 1) {
            const override = document.createElement("input");
            override.placeholder = t("Use destination folder");
            override.setAttribute("list", field.list.id);
            override.setAttribute("aria-label", t("Folder for {name}", { name: name.textContent }));
            override.oninput = () => override.setCustomValidity("");
            entry.directory = override;
            row.append(titledField(t("Destination folder"), override));
        }
        list.append(row);
    }
    field.form.append(list);
    const valid = () => {
        for (const entry of fresh) {
            const input = entry.directory ?? field.input;
            const raw = input.value.trim();
            const dir = raw ? raw.replace(/\/+$/, "") : field.directory();
            const prefix = dir && dir !== "." ? `${dir}/` : "";
            input.setCustomValidity(
                raw.startsWith("/") || (prefix && !localFile(dir)) || !prefix.startsWith(within)
                    ? t("Enter a relative folder path")
                    : "",
            );
            if (!input.reportValidity()) return false;
        }
        return field.valid();
    };
    const answer = await showDialog(t("Add files"), field.form, [
        { value: "", label: t("Cancel") },
        { value: "apply", label: t("Add files"), valid },
    ]);
    return answer === "apply" ? field.directory() : undefined;
}
