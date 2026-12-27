import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { isScalar, parseDocument } from "yaml";
import {
    flattenTree,
    migrateDocumentIcon,
    parseManifest,
} from "../../engine/src/core/content-metadata.js";
import { migrateCollections } from "../../engine/src/core/formats.js";
import { documentPathErrors } from "../../engine/src/core/routing.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { t } from "./i18n.js";

class AccentPicker extends WidgetType {
    constructor(
        readonly from: number,
        readonly token: string,
        readonly color: string,
    ) {
        super();
    }
    override eq(other: AccentPicker): boolean {
        return this.from === other.from && this.token === other.token && this.color === other.color;
    }
    toDOM(view: EditorView): HTMLElement {
        const picker = document.createElement("input");
        picker.type = "color";
        picker.className = "cm-accent-picker";
        picker.setAttribute("aria-label", t("Choose accent color"));
        picker.title = t("Choose accent color");
        picker.dataset.i18nAriaLabel = picker.dataset.i18nTitle = "Choose accent color";
        if (/^#[\da-f]{6}$/i.test(this.color)) picker.value = this.color;
        picker.onchange = () => {
            if (!picker.isConnected || view.state.facet(EditorState.readOnly)) return;
            const from = this.from,
                to = from + this.token.length;
            const doc = view.state.doc;
            if (doc.sliceString(from, to) !== this.token) return;
            const before = doc.sliceString(Math.max(0, from - 1), from) === ":" ? " " : "";
            const after = doc.sliceString(to, to + 1) === "#" ? " " : "";
            const quote = this.token.startsWith("'") ? "'" : '"';
            view.dispatch({
                changes: { from, to, insert: before + quote + picker.value + quote + after },
                userEvent: "input",
            });
        };
        return picker;
    }
}

export const manifestAccentPicker = () =>
    EditorView.decorations.compute(["doc", EditorState.readOnly], (state) => {
        const raw = state.doc.toString();
        if (state.facet(EditorState.readOnly) || !raw.includes("accent_color"))
            return Decoration.none;
        const value = parseDocument(raw).getIn(["system", "accent_color"], true);
        if (!isScalar(value) || !value.range) return Decoration.none;
        const [from, to] = value.range;
        const widget = new AccentPicker(from, raw.slice(from, to), String(value.value ?? ""));
        return Decoration.set([Decoration.widget({ widget, side: 1 }).range(to)]);
    });

export const manifestErrors = (raw: string): string[] => {
    const document = parseDocument(raw);
    if (document.errors.length) return document.errors.map((error) => error.message);
    try {
        const manifest = parseManifest(document.toJS());
        return [...manifest.errors, ...documentPathErrors(flattenTree(manifest.tree))];
    } catch (error) {
        return [error instanceof Error ? error.message : String(error)];
    }
};

export const updateManifestSetting = (raw: string, path: string[], value: unknown): string => {
    const document = parseDocument(raw);
    if (document.errors.length) throw new Error(document.errors[0]?.message);
    migrateDocumentIcon(document);
    migrateCollections(document);
    if (path[0] === "document" && path[1] === "icon" && path.length === 3) {
        const icon = document.getIn(["document", "icon"], true);
        if (isScalar(icon) && typeof icon.value === "string")
            document.setIn(
                ["document", "icon"],
                document.createNode({ light: icon, dark: icon.clone() }),
            );
    }
    if (value === undefined) document.deleteIn(path);
    else {
        for (let length = 1; length < path.length; length++) {
            const parent = path.slice(0, length);
            if (document.hasIn(parent) && document.getIn(parent) == null)
                document.setIn(parent, document.createNode({}));
        }
        document.setIn(path, value);
    }
    return document.toString({ lineWidth: 0 });
};

export const manifestPathCompletion = async (
    context: CompletionContext,
    workspace: string,
): Promise<CompletionResult | null> => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    let match =
        /^\s*(?:-\s+)?(?:url|schema|licence|gitignore|icon|light|dark|upload_directory|viewer|path|svg):\s*(["']?)([^"'\n]*)$/.exec(
            before,
        );
    if (!match && /^\s*-\s/.test(before)) {
        const indent = before.search(/\S/);
        for (let n = line.number - 1; n > 0; n--) {
            const parent = context.state.doc.line(n).text;
            if (!parent.trim() || parent.trimStart().startsWith("#")) continue;
            if (parent.search(/\S/) >= indent) continue;
            if (/^\s*(?:files|folders|skills|inline_viewers):\s*$/.test(parent))
                match = /^\s*-\s+(["']?)([^"'\n]*)$/.exec(before);
            break;
        }
    }
    if (!match) return null;
    const quote = match[1] ?? "";
    const prefix = match[2] ?? "";
    if (/[:#]/.test(prefix) || prefix.startsWith("/")) return null;
    try {
        const paths = await pageWorkspace(workspace).request<string[]>("files", {
            action: "complete",
            prefix,
            ...(/^\s*gitignore:/.test(before) ? { includeIgnoreFiles: true } : {}),
        });
        if (context.aborted) return null;
        return {
            from: context.pos - prefix.length - quote.length,
            to: context.pos + Number(!!quote && line.text[context.pos - line.from] === quote),
            options: paths.map((path) => ({
                label: path,
                apply: JSON.stringify(path),
                type: path.endsWith("/") ? "namespace" : "text",
            })),
        };
    } catch {
        return null;
    }
};
