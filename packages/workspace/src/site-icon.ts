import { Document, isScalar, isSeq, parseDocument } from "yaml";
import { existsSync } from "../../engine/src/compiler/host.js";
import { ICONS_DIR, projectIcon, squareSvg } from "../../engine/src/compiler/icons.js";
import { manifestFile, parseManifestText } from "../../engine/src/compiler/manifest.js";
import { readTextfile, textfilePath, writeTextfile } from "../../engine/src/compiler/textfile.js";
import { migrateDocumentIcon } from "../../engine/src/core/content-metadata.js";
import { defaultFilePath } from "../../engine/src/core/files.js";

export const siteIconResponse = (
    root: string,
    input: Record<string, unknown> | undefined,
): { status: number; body: { icon: string } | { error: string } } => {
    try {
        const reference = input?.path;
        const svg =
            reference !== undefined
                ? projectIcon(root, reference)
                : typeof input?.data === "string"
                  ? squareSvg(Buffer.from(input.data, "base64").toString("utf8"))
                  : undefined;
        if (!svg)
            return {
                status: 400,
                body: { error: "specify an svg (viewBox or width / height required)" },
            };
        const raw = existsSync(textfilePath(root, manifestFile(root)))
            ? readTextfile(root, manifestFile(root))
            : null;
        const manifest = parseManifestText(raw ?? "[]", manifestFile(root));
        if (manifest.errors.length)
            return { status: 409, body: { error: manifest.errors.join("\n") } };
        const theme = input?.theme ?? "light";
        if (theme !== "light" && theme !== "dark")
            throw new Error("Expected a light or dark theme");
        const configured =
            manifest.format !== undefined
                ? (manifest.themeIcons?.[theme] ??
                  (manifest.format === "document" && !manifest.themeIcons
                      ? manifest.icon
                      : undefined))
                : manifest.icon;
        const file =
            (typeof reference === "string" ? reference : undefined) ??
            configured ??
            (manifest.files?.defaultLayout !== false
                ? defaultFilePath(
                      manifest.format !== undefined ? `_site-${theme}.svg` : "_site.svg",
                  )
                : `${ICONS_DIR}/_site${manifest.format !== undefined ? `-${theme}` : ""}.svg`);
        if (reference === undefined && !configured && existsSync(textfilePath(root, file)))
            return {
                status: 409,
                body: { error: `${file} already exists; set dooc.yaml's icon to use it` },
            };
        if (reference === undefined) {
            const base = existsSync(textfilePath(root, file)) ? readTextfile(root, file) : null;
            if (!writeTextfile(root, file, svg, base))
                return { status: 409, body: { error: "Icon changed externally. Try again." } };
        }
        const parsed = parseDocument(raw ?? "docs: []\n");
        const document =
            isSeq(parsed.contents) || parsed.contents == null
                ? new Document({ docs: parsed.toJS() ?? [] })
                : parsed;
        const migrated = migrateDocumentIcon(document);
        if (configured !== file || migrated) {
            if (configured !== file && manifest.format !== undefined) {
                const key = [manifest.format === "document" ? "document" : "left_sidebar", "icon"];
                const previous = document.getIn(key, true);
                if (isScalar(previous) && typeof previous.value === "string")
                    document.setIn(
                        key,
                        document.createNode({ light: previous, dark: previous.clone() }),
                    );
                document.setIn([...key, theme], file);
            } else if (configured !== file) document.set("icon", file);
            if (!writeTextfile(root, manifestFile(root), document.toString(), raw))
                return { status: 409, body: { error: "Manifest changed externally. Try again." } };
        }
        return {
            status: 200,
            body: { icon: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` },
        };
    } catch (error) {
        return {
            status: 400,
            body: { error: error instanceof Error ? error.message : String(error) },
        };
    }
};
