import { gzipSync } from "node:zlib";
import { assetDirectory } from "./build-output.js";
import { clientContentType } from "./static-client.js";

type AssetEntry = [path: string, size: number, type: string];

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

async function openEmbeddedApplication(): Promise<void> {
    const index = document.getElementById("dooc-application-files")?.textContent;
    const archive = document.getElementById("dooc-application")?.textContent;
    if (!index || !archive) throw new Error("Missing embedded application files");
    const entries: AssetEntry[] = JSON.parse(index);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for (let start = 0; start < archive.length; start += 65536)
        parts.push(
            Uint8Array.from(atob(archive.slice(start, start + 65536)), (c) => c.charCodeAt(0)),
        );
    const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream("gzip"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const assets: Record<string, string> = Object.create(null);
    let offset = 0;
    let worker: Uint8Array<ArrayBuffer> | undefined;
    for (const [path, size, type] of entries) {
        const data = bytes.subarray(offset, offset + size);
        offset += size;
        if (path === "/assets/workspace-worker.js") worker = data;
        else assets[path] = URL.createObjectURL(new Blob([data], { type }));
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

export function applicationHtml(
    files: ReadonlyMap<string, Buffer>,
    product: "editor" | "reader",
): string {
    const shell = applicationShell(files, product);
    const entries: AssetEntry[] = [];
    const parts: Buffer[] = [];
    for (const [path, data] of files) {
        if (path === "index.html") continue;
        entries.push([`/${path}`, data.length, clientContentType(path)]);
        parts.push(data);
    }
    const archive = gzipSync(Buffer.concat(parts)).toString("base64");
    const bootstrap = `(${installApplicationNavigation.toString()})();
    (${openEmbeddedApplication.toString()})().catch(error => {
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
