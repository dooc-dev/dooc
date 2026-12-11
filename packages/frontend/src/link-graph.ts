import { linkedMarkdownFile } from "../../engine/src/compiler/compile.js";
import { isContentPage } from "../../engine/src/core/content-metadata.js";
import { escapeHtml } from "../../engine/src/core/escape-html.js";
import { missingLibrarySource } from "../../engine/src/core/library-reference.js";
import { docPath } from "../../engine/src/core/routing.js";
import { docDisplayName } from "../../engine/src/core/taxonomy.js";
import type { Entry, Site } from "./document-application.js";
import { type LinkGraphPage, renderLinkGraph } from "./link-graph-view.js";

/** Manifest files select a subtree. Markdown files select the links touching that page. */
export function linkGraphHtml(
    site: Site,
    manifest: string,
    file: string,
    title?: string,
    draft?: Pick<Entry, "sourceFile" | "documentRefs">,
): string {
    const section = site.entries.find((entry) => entry.included && entry.origin === file);
    const scope = new Set<string>();
    if (section) scope.add(section.id);
    const registered = new Set<string>();
    const pages: LinkGraphPage[] = [];
    for (const entry of site.entries) {
        if (entry.parent && scope.has(entry.parent)) scope.add(entry.id);
        const source = entry.sourceFile;
        if (!source || !isContentPage(entry)) continue;
        registered.add(source);
        if (section && !scope.has(entry.id)) continue;
        pages.push({
            file: source,
            title: docDisplayName(entry.frontmatter, source),
            href: site.ctx.docLinks?.get(source) ?? docPath(site.entries, entry.id),
            links: draft?.sourceFile === source ? draft.documentRefs : entry.documentRefs,
        });
    }
    const focus = file !== manifest && !section ? file : undefined;
    if (focus && !registered.has(focus))
        return `<p role="alert">${escapeHtml(missingLibrarySource("link-graph", file))}</p>`;
    const files = site.filePaths && new Set(site.filePaths);
    return renderLinkGraph(
        pages,
        { title: title || "Link graph", source: file, focus },
        (target) => {
            if (registered.has(target)) return;
            const exists = files
                ? files.has(target)
                : site.root && linkedMarkdownFile(site.root, target);
            return {
                file: target,
                title: target.split("/").pop() || target,
                href: exists ? `/_files/file/${encodeURIComponent(target)}` : undefined,
            };
        },
    );
}
