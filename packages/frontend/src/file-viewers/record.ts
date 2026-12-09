import { parse as parseToml } from "smol-toml";
import { parse } from "yaml";
import { escapeHtml } from "../../../engine/src/core/escape-html.js";
import { FileViewer } from "./viewer.js";
export default class RecordViewer extends FileViewer {
    async renderFile() {
        const source = await this.file.text();
        let record: unknown;
        try {
            record = parse(source);
        } catch {}
        const data =
            record && typeof record === "object" && !Array.isArray(record)
                ? record
                : parseToml(source);
        return `<dl class="subformat-card-meta">${Object.entries(data)
            .map(
                ([key, value]) =>
                    `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(typeof value === "object" ? JSON.stringify(value) : String(value))}</dd></div>`,
            )
            .join("")}</dl>`;
    }
}
