import { gzipSync, inflateRawSync } from "node:zlib";
import {
    decodeApplicationArchive,
    encodeApplicationArchive,
} from "../../engine/src/compiler/application-archive.js";
import { extensionDirectory } from "../../engine/src/core/extension-directory.js";
import { assetDirectory } from "./build-output.js";
import { clientContentType } from "./static-client.js";

type Viewer = [offset: number, compressed: number, length: number];
type AssetEntry = [path: string, size: number, type: string, viewer?: Viewer];

// Static hosts only need to serve the physical entry, including when reloading a document.
function installApplicationNavigation(): void {
    const shell = new URL(location.href);
    const prefix = "#dooc-route=";
    const routes = {
        get page(): URL {
            const current = new URL(location.href);
            if (!current.hash.startsWith(prefix))
                return new URL(`/${current.search}${current.hash}`, shell);
            try {
                const path = decodeURIComponent(current.hash.slice(prefix.length));
                const route = new URL(path, shell);
                if (
                    path.startsWith("/") &&
                    !path.startsWith("//") &&
                    route.host === shell.host &&
                    route.protocol === shell.protocol &&
                    !route.username &&
                    !route.password
                )
                    return route;
            } catch {
                // An incomplete bookmark opens the root document.
            }
            return new URL("/", shell);
        },
        href(value: string | URL): string {
            const url = new URL(value, this.page);
            if (url.origin !== shell.origin || url.protocol !== shell.protocol) return url.href;
            const target = new URL(shell);
            target.hash = prefix + encodeURIComponent(url.pathname + url.search + url.hash);
            return target.href;
        },
    };
    globalThis.__doocAppNavigation = routes;
}

async function openEmbeddedApplication(decode: typeof decodeApplicationArchive): Promise<void> {
    const index = document.getElementById("dooc-application-files")?.textContent;
    const archive = document.getElementById("dooc-application")?.textContent;
    if (!index || !archive) throw new Error("Missing embedded application files");
    const entries: AssetEntry[] = JSON.parse(index);
    const stream = new Blob([decode(archive)])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const assets: Record<string, string> = Object.create(null);
    let offset = 0;
    let worker: Uint8Array<ArrayBuffer> | undefined;
    for (const [path, size, type, viewer] of entries) {
        const data = bytes.subarray(offset, offset + size);
        offset += size;
        if (path === "/assets/workspace-worker.js") worker = data;
        else assets[path] = URL.createObjectURL(new Blob([data], { type }));
        if (viewer) {
            const [start, compressed, length] = viewer;
            const stream = new Blob([data.subarray(start, start + compressed)])
                .stream()
                .pipeThrough(new DecompressionStream("deflate-raw"));
            const script = await new Response(stream).arrayBuffer();
            if (script.byteLength !== length) throw new Error("Incomplete viewer module");
            assets[`${path.slice(0, -4)}.js`] = URL.createObjectURL(
                new Blob([script], { type: "text/javascript" }),
            );
        }
    }
    if (offset !== bytes.length || !worker || !assets["/assets/client.js"])
        throw new Error("Incomplete application archive");
    const workerConfig = `globalThis.__doocClientAssets = ${JSON.stringify(assets)};\n`;
    assets["/assets/workspace-worker.js"] = URL.createObjectURL(
        new Blob([workerConfig, worker], { type: "text/javascript" }),
    );
    globalThis.__doocClientAssets = assets;
    for (const style of document.querySelectorAll("style")) {
        if (style.textContent?.includes('local("dooc-embedded-font")'))
            style.textContent = style.textContent.replaceAll(
                'local("dooc-embedded-font")',
                `url("${assets["/assets/fonts/udev-gothic-regular.woff2"]}")`,
            );
    }
    const script = document.createElement("script");
    script.src = assets["/assets/client.js"];
    document.body.append(script);
}

const clientEntry = '<script src="/assets/client.js"></script>';

function applicationShell(
    files: ReadonlyMap<string, Buffer>,
    product: "editor" | "reader",
): string {
    const shell = files.get("index.html")?.toString("utf8");
    if (
        !shell?.includes(clientEntry) ||
        !files.has("assets/workspace-worker.js") ||
        !files.has("assets/client.js")
    )
        throw new Error("Missing application shell or browser bundle");
    return shell.replace(
        "<title>dooc</title>",
        `<title>dooc ${product}</title><link rel="icon" href="data:,">`,
    );
}

export function splitApplication(
    files: ReadonlyMap<string, Buffer>,
    product: "editor" | "reader",
): { data: string; files: Map<string, Buffer> } {
    let shell = applicationShell(files, product);
    const assets = new Map(files);
    assets.delete("index.html");
    const paths = JSON.stringify([...assets.keys()].sort());
    const bootstrap = `(${installApplicationNavigation.toString()})();
{
    const base = new URL("../", document.currentScript.src);
    globalThis.__doocClientAssets = Object.fromEntries(${paths}.map(path => ["/" + path, new URL(path, base).href]));
}`;
    assets.set("assets/application.js", Buffer.from(bootstrap));
    const style = /<style>([\s\S]*?)<\/style>/.exec(shell);
    if (style)
        assets.set(
            "assets/application.css",
            Buffer.from((style[1] ?? "").replaceAll("url(/assets/", "url(./")),
        );
    const directory = assetDirectory(assets);
    if (style)
        shell = shell.replace(
            style[0],
            `<link rel="stylesheet" href="./${directory}/assets/application.css">`,
        );
    const data = shell.replace(
        clientEntry,
        `<script src="./${directory}/assets/application.js"></script><script src="./${directory}/assets/client.js"></script>`,
    );
    return {
        data,
        files: new Map([...assets].map(([path, bytes]) => [`${directory}/${path}`, bytes])),
    };
}

// The installer needs the byte-exact release ZIP. Its viewer.js can also
// supply the normal module URL when both representations are identical.
function packedViewers(files: ReadonlyMap<string, Buffer>) {
    const viewers = new Map<string, Viewer>();
    for (const [path, zip] of files) {
        if (!/^assets\/viewers\/[\w-]+\.zip$/.test(path)) continue;
        const js = files.get(`${path.slice(0, -4)}.js`);
        if (!js) continue;
        const entry = extensionDirectory(zip).find(
            ({ nameAt, length }) => zip.toString("utf8", nameAt, nameAt + length) === "viewer.js",
        );
        if (!entry || entry.method !== 8 || entry.size !== js.length) continue;
        const { start, compressed, size } = entry;
        if (
            inflateRawSync(zip.subarray(start, start + compressed), {
                maxOutputLength: size,
            }).equals(js)
        )
            viewers.set(path, [start, compressed, size]);
    }
    return viewers;
}

export function applicationHtml(
    files: ReadonlyMap<string, Buffer>,
    product: "editor" | "reader",
): string {
    const shell = applicationShell(files, product);
    const entries: AssetEntry[] = [];
    const parts: Buffer[] = [];
    const viewers = packedViewers(files);
    for (const [path, data] of files) {
        if (path === "index.html") continue;
        if (path.endsWith(".js") && viewers.has(`${path.slice(0, -3)}.zip`)) continue;
        const entry: AssetEntry = [`/${path}`, data.length, clientContentType(path)];
        const viewer = viewers.get(path);
        if (viewer) entry.push(viewer);
        entries.push(entry);
        parts.push(data);
    }
    const archive = encodeApplicationArchive(gzipSync(Buffer.concat(parts), { level: 9 }));
    const bootstrap = `(${installApplicationNavigation.toString()})();
    (${openEmbeddedApplication.toString()})(${decodeApplicationArchive.toString()}).catch(error => {
        document.getElementById("client-loading").textContent = "Could not open the application: " + error.message;
    });`;
    return shell
        .replaceAll("url(/assets/fonts/udev-gothic-regular.woff2)", 'local("dooc-embedded-font")')
        .replace(
            clientEntry,
            () =>
                `<script id="dooc-application-files" type="application/json">${JSON.stringify(entries)}</script><script id="dooc-application" type="application/octet-stream">${archive}</script><script>${bootstrap}</script>`,
        );
}
