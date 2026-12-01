import { workspaceConnection } from "../../workspace/src/connection.js";

const memory = new Map<string, string>();
export const subformatDraftKey = (workspace: string, type: string): string => {
    const connection = workspaceConnection(workspace);
    return (
        "dooc:subformat-draft:" +
        JSON.stringify([
            document.body.dataset.draftProject,
            connection?.family,
            connection?.branch,
            connection?.manifest,
            workspace,
            type,
        ])
    );
};
export const readSubformatDraft = (key: string): Record<string, string> | undefined => {
    try {
        const raw = memory.get(key) ?? sessionStorage.getItem(key);
        if (raw) return JSON.parse(raw);
    } catch {}
    return undefined;
};

export const writeSubformatDraft = (key: string, values?: Record<string, string>): boolean => {
    if (values) memory.set(key, JSON.stringify(values));
    else memory.delete(key);
    try {
        if (values) sessionStorage.setItem(key, memory.get(key) as string);
        else sessionStorage.removeItem(key);
        return true;
    } catch {
        return false;
    }
};
export const bindSubformatDraft = (form: HTMLFormElement, key: string, dismiss: () => void) => {
    const controls = [...form.elements].filter(
        (item): item is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
            (item instanceof HTMLInputElement ||
                item instanceof HTMLSelectElement ||
                item instanceof HTMLTextAreaElement) &&
            !!item.name,
    );
    const restored = readSubformatDraft(key);
    if (restored) {
        for (const control of controls)
            if (typeof restored[control.name] === "string")
                control.value = restored[control.name] as string;
        form.dataset.editorDraft = restored.editorDraft ?? "";
        form.dataset.dirty = "true";
    }
    form.dataset.draftKey = key;
    const store = () => {
        if (form.dataset.dirty !== "true") return;
        const values = Object.fromEntries(controls.map((control) => [control.name, control.value]));
        if (writeSubformatDraft(key, { ...values, editorDraft: form.dataset.editorDraft ?? "" }))
            form.dataset.cached = "true";
        else delete form.dataset.cached;
    };
    if (restored) store();
    form.addEventListener("input", () => {
        form.dataset.dirty = "true";
        store();
    });
    form.addEventListener("docs:park-subformat-draft", () => {
        if (controls.some((control) => control.matches(":disabled"))) return;
        store();
        dismiss();
    });
    return () => writeSubformatDraft(key);
};
