import type { FileViewerRelease } from "../../../plugins/src/index.js";
import { formatIcon, viewerIcon } from "../../engine/src/core/format-icons.js";
import { defaultViewerMap, normalizePreviewDomain } from "../../engine/src/core/previewers.js";
import { confirmDialog, showDialog } from "./edit-dialog.js";
import {
    bundledCatalogUrl,
    domainViewer,
    installCatalogViewer,
    removeFileViewer,
    saveViewerPreferences,
    viewerCatalog,
    viewerList,
    viewerPreferences,
} from "./file-viewer-registry.js";
import { titledField } from "./form-controls.js";
import { t } from "./i18n.js";
import { projectViewers, updateProjectViewer } from "./project-viewers.js";

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
};

const reviewCode = async (label: string, source: string, hash: string, code: string) => {
    const body = node("div");
    const details = node("details");
    const text = node("textarea");
    text.readOnly = true;
    text.spellcheck = false;
    text.rows = 10;
    text.value = code;
    text.setAttribute("aria-label", t("Viewer source"));
    details.append(node("summary", t("Viewer source")), text);
    body.append(
        node("p", `${label}\n${source}\nSHA-256 ${hash}`),
        node(
            "p",
            t(
                "This JavaScript runs with full access to the reader and its workspace. Only approve code you trust.",
            ),
        ),
        details,
    );
    return (
        (await showDialog(t("Review viewer"), body, [
            { value: "", label: t("Cancel") },
            { value: "approve", label: t("Trust and enable") },
        ])) === "approve"
    );
};

export const fileViewerPanel = (scope: string, workspace: string) => {
    const section = node("section");
    section.setAttribute("aria-label", t("File viewers"));
    const message = node("p");
    message.setAttribute("role", "status");
    const list = node("div");
    list.className = "extension-list";
    const requested = node("div");
    requested.className = "extension-list";
    const act = (label: string, action: () => void | Promise<void>) => {
        const button = node("button", t(label));
        button.type = "button";
        button.className = "extension-button";
        button.onclick = async () => {
            button.disabled = true;
            try {
                await action();
                message.textContent = "";
            } catch (error) {
                message.textContent = error instanceof Error ? error.message : String(error);
            } finally {
                button.disabled = false;
            }
        };
        return button;
    };
    const ext = node("input");
    ext.placeholder = ".png";
    const options = node("select");
    const mapping = node("div");
    mapping.className = "extension-fields";
    const prefs = () => viewerPreferences(scope);
    const setMap = () => {
        const key = ext.value.trim().replace(/^\./, "").toLowerCase();
        if (!/^[a-z0-9][a-z0-9_+#-]*$/.test(key)) throw new Error(t("Enter a file extension"));
        const p = prefs();
        if (options.value === ":default") delete p.map[key];
        else
            Object.defineProperty(p.map, key, {
                enumerable: true,
                configurable: true,
                writable: true,
                value: options.value || null,
            });
        saveViewerPreferences(scope, p);
    };
    mapping.append(
        titledField(t("File extension"), ext),
        titledField(t("File viewer"), options),
        act("Apply", setMap),
    );
    const domain = node("input");
    domain.placeholder = "example.com";
    const domainOptions = node("select");
    const domainMapping = node("div");
    domainMapping.className = "extension-fields";
    domainMapping.append(
        titledField(t("Domain"), domain),
        titledField(t("URL viewer"), domainOptions),
        act("Apply domain", () => {
            const p = prefs();
            p.domains = {
                ...p.domains,
                [normalizePreviewDomain(domain.value)]: domainOptions.value || null,
            };
            saveViewerPreferences(scope, p);
        }),
    );
    const catalogUrl = node("input");
    catalogUrl.type = "url";
    catalogUrl.value = bundledCatalogUrl();
    const releases = node("div");
    const marketplace = node("details");
    const catalog = node("div");
    catalog.className = "extension-fields";
    catalog.append(
        titledField(t("Marketplace catalog URL"), catalogUrl),
        act("Load catalog", async () => {
            const rows = await viewerCatalog(catalogUrl.value);
            releases.replaceChildren();
            for (const release of rows) {
                const line = node("div");
                line.className = "extension-row";
                const name = node("div", `${release.name} ${release.version}`);
                name.className = "extension-info";
                const archive = node("a", t("Download ZIP"));
                archive.href = release.url;
                archive.download = `${release.name.split("/").pop()}.zip`;
                line.append(
                    name,
                    archive,
                    act("Install", () => trustRelease(release)),
                );
                releases.append(line);
            }
        }),
    );
    marketplace.append(node("summary", t("Marketplace")), catalog, releases);
    const trustRelease = async (release: FileViewerRelease) => {
        if (
            !(await confirmDialog(
                t("Trust and install {name} in this browser?", {
                    name: `${release.name} ${release.version}`,
                }),
                t("Install"),
            ))
        )
            return;
        await installCatalogViewer(release);
    };
    function render() {
        const p = prefs();
        const records = (document.body.dataset.viewerRecords ?? "").split(",").filter(Boolean);
        const assignments = new Map<string, string | null>(
            document.body.hasAttribute("data-minimum")
                ? [
                      ["md", "markdown"],
                      ["markdown", "markdown"],
                  ]
                : defaultViewerMap,
        );
        if (!document.body.hasAttribute("data-minimum"))
            for (const key of records) assignments.set(key, "record");
        requested.replaceChildren();
        const project = projectViewers(workspace);
        if (project) {
            requested.append(node("h3", t("Project viewers")));
            for (const request of project.requests) {
                const { source, ext, origin, inline, choice } = request;
                const row = node("div");
                row.className = "extension-row";
                row.dataset.viewerSource = source;
                const info = node("div");
                info.className = "extension-info";
                const label = [
                    `.${ext}`,
                    inline ? t("Inline view") : t("File viewer"),
                    request.name,
                    origin ?? project.manifest,
                ]
                    .filter(Boolean)
                    .join(" · ");
                info.append(node("strong", label), node("small", source));
                row.innerHTML = formatIcon(ext);
                row.append(info);
                if (choice && !inline && !origin) assignments.set(ext, choice.name);
                if (source.startsWith("dooc:")) {
                    row.append(node("small", t("Bundled")));
                } else {
                    if (choice?.release)
                        info.append(node("small", `SHA-256 ${choice.release.hash.slice(0, 12)}…`));
                    row.append(
                        act(choice ? "Review update" : "Review viewer", () =>
                            updateProjectViewer(workspace, request, (hash, code) =>
                                reviewCode(label, source, hash, code),
                            ),
                        ),
                    );
                    if (choice)
                        row.append(
                            act("Revoke approval", () => updateProjectViewer(workspace, request)),
                        );
                }
                if (!inline && Object.hasOwn(p.map, ext))
                    info.append(node("small", t("Overridden in this browser")));
                requested.append(row);
            }
        }
        for (const [key, name] of Object.entries(p.map)) assignments.set(key, name);
        const selected = options.value;
        const empty = node("option", t("Source link"));
        empty.value = "";
        const reset = node("option", t("Use project default"));
        reset.value = ":default";
        options.replaceChildren(empty, reset);
        const selectedDomain = domainOptions.value;
        const service = node("option", t("Service plugin or link"));
        service.value = "";
        domainOptions.replaceChildren(service);
        list.replaceChildren();
        for (const { name, bundled, hash, version, inline, domains } of viewerList(
            document.body.hasAttribute("data-minimum"),
        )) {
            const option = node("option", name);
            options.append(option);
            if (domains.length) domainOptions.append(node("option", name));
            const claimed = [...new Set([...domains, ...Object.keys(p.domains ?? {})])].filter(
                (host) => domainViewer(scope, host)?.name === name,
            );
            const row = node("div");
            row.className = "extension-row";
            row.dataset.viewerName = name;
            if (bundled) row.innerHTML = viewerIcon(name);
            const info = node("div");
            info.className = "extension-info";
            const extensions = [...assignments]
                .filter(([, viewer]) => viewer === name)
                .map(([key]) => `.${key}`);
            info.append(
                node("strong", name),
                node(
                    "small",
                    [
                        version ?? t("Bundled"),
                        extensions.join(", "),
                        inline &&
                            `${inline.formats.map((key) => `.${key}`).join(", ")} › ${inline.label}`,
                        claimed.join(", "),
                    ]
                        .filter(Boolean)
                        .join(" · "),
                ),
            );
            const disabled = p.disabled.includes(name);
            const buttons = node("div");
            buttons.className = "extension-actions";
            buttons.append(
                act(disabled ? "Enable" : "Disable", () => {
                    const current = prefs();
                    current.disabled = disabled
                        ? current.disabled.filter((item) => item !== name)
                        : [...new Set([...current.disabled, name])];
                    saveViewerPreferences(scope, current);
                }),
            );
            if (hash)
                buttons.append(
                    act(bundled ? "Restore bundled viewer" : "Remove", async () => {
                        if (
                            !(await confirmDialog(
                                t("Remove installed viewer {name}?", { name }),
                                t("Remove"),
                            ))
                        )
                            return;
                        await removeFileViewer(name);
                    }),
                );
            row.append(info, buttons);
            list.append(row);
        }
        options.value = selected;
        domainOptions.value = selectedDomain;
        domainMapping.hidden = domainOptions.options.length === 1;
    }
    section.append(
        node("h2", t("File viewers")),
        requested,
        list,
        mapping,
        domainMapping,
        marketplace,
        message,
    );
    return { section, render };
};
