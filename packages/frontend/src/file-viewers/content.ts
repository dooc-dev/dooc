import { FileViewer } from "./viewer.js";

/** Standalone viewers import only the parser and renderer for their file type. */
export const contentViewer = <T extends { errors: { message: string }[] }>(
    parse: (source: string, name: string) => T,
    render: (parsed: T) => string,
) =>
    class extends FileViewer {
        async renderFile() {
            const parsed = parse(await this.file.text(), this.file.name);
            if (parsed.errors.length)
                throw new Error(parsed.errors.map((e) => e.message).join("\n"));
            return render(parsed);
        }
    };
