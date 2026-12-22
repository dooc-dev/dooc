import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";
import "./engine-setup.ts";
import { readExtensionZip } from "../../packages/engine/src/core/extension-package.ts";
import { PREVIEWERS } from "../../packages/engine/src/core/previewers.ts";
import { createPluginRuntime } from "../../packages/server/src/plugins/runtime.ts";
import { isPluginError, PluginError } from "../../plugins/src/oauth.ts";
import { runNpm } from "./npm.mjs";

const root = resolve(import.meta.dirname, "../..");
const manifest = JSON.parse(readFileSync(join(root, "plugins/package.json"), "utf8"));
assert.equal(manifest.name, "@dooc-dev/dooc-plugin");
assert.deepEqual(manifest.publishConfig, {
    registry: "https://registry.npmjs.org",
    access: "public",
});
const output = join(root, "build/packages");
const consumer = mkdtempSync(join(tmpdir(), "dooc-plugin-consumer-"));
const standalone = mkdtempSync(join(tmpdir(), "dooc-plugin-source-"));
const cache = join(tmpdir(), "dooc-plugin-npm-cache");
const originalFetch = globalThis.fetch;
try {
    for (const path of ["src", "package.json", "tsconfig.json", "LICENSE"]) {
        cpSync(join(root, "plugins", path), join(standalone, path), { recursive: true });
    }
    execFileSync(
        process.execPath,
        [
            join(root, "node_modules/typescript/bin/tsc"),
            "-p",
            ".",
            "--typeRoots",
            join(root, "node_modules/@types"),
        ],
        { cwd: standalone, stdio: "inherit" },
    );
    execFileSync("pnpm", ["run", "build:plugin"], { cwd: root, stdio: "inherit" });
    mkdirSync(output, { recursive: true });
    const [packed] = JSON.parse(
        runNpm(
            [
                "pack",
                "./plugins",
                "--ignore-scripts",
                "--json",
                "--pack-destination",
                output,
                "--cache",
                cache,
            ],
            { cwd: root, encoding: "utf8" },
        ),
    );
    assert.equal(packed.name, manifest.name);
    assert.equal(packed.version, manifest.version);
    assert.deepEqual(
        packed.files.map((file) => file.path).sort(),
        [
            "LICENSE",
            "dist/viewers/catalog.json",
            ...PREVIEWERS.flatMap(({ id }) => [`dist/viewers/${id}.js`, `dist/viewers/${id}.zip`]),
            "dist/plugins/actions.d.ts",
            "dist/plugins/actions.js",
            "dist/plugins/blocks.d.ts",
            "dist/plugins/blocks.js",
            "dist/plugins/view.d.ts",
            "dist/plugins/view.js",
            "dist/plugins/index.d.ts",
            "dist/plugins/index.js",
            "dist/plugins/oauth.d.ts",
            "dist/plugins/oauth.js",
            "dist/plugins/types.d.ts",
            "dist/plugins/types.js",
            "dist/plugins/transport.d.ts",
            "dist/plugins/transport.js",
            "package.json",
        ].sort(),
    );
    assert.equal(manifest.dependencies, undefined);
    assert.equal(manifest.peerDependencies, undefined);
    const archive = join(output, packed.filename);
    writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
    runNpm(
        [
            "install",
            archive,
            "--ignore-scripts",
            "--package-lock=false",
            "--no-audit",
            "--no-fund",
            "--cache",
            cache,
        ],
        { cwd: consumer, stdio: "inherit" },
    );
    const files = join(consumer, "node_modules", manifest.name, "dist/viewers");
    const catalog = JSON.parse(readFileSync(join(files, "catalog.json"), "utf8"));
    assert.deepEqual(catalog.map(({ name }) => name).sort(), PREVIEWERS.map(({ id }) => id).sort());
    for (const release of catalog) {
        const bytes = readFileSync(join(files, `${release.name}.zip`));
        assert.equal(createHash("sha256").update(bytes).digest("hex"), release.sha256);
        const pkg = await readExtensionZip(bytes, async (data, size) =>
            inflateRawSync(data, { maxOutputLength: Math.max(1, size) }),
        );
        assert.equal(pkg.fileViewer, true);
        assert.equal(pkg.name, release.name);
        assert.equal(pkg.version, manifest.version);
        assert.equal(release.url, `./${pkg.name}.zip`);
        assert.deepEqual(
            Buffer.from(pkg.files.find(({ name }) => name === pkg.main).data),
            readFileSync(join(files, `${pkg.name}.js`)),
        );
    }
    const sdk = await import(
        pathToFileURL(join(consumer, "node_modules", manifest.name, "dist/plugins/index.js")).href
    );
    assert.deepEqual(sdk.parseOAuthToken({ access_token: "fixture", token_type: "Bearer" }), {
        access_token: "fixture",
    });
    assert.throws(() => sdk.parseOAuthToken({ access_token: "bot", token_type: "bot" }));
    assert(!(new sdk.PluginError(401, "Reconnect") instanceof PluginError));
    assert(isPluginError(new sdk.PluginError(401, "Reconnect")));
    assert(!isPluginError(new sdk.PluginError(200, "Invalid status")));
    writeFileSync(
        join(consumer, "check.ts"),
        `
import { parseOAuthToken, PluginError } from ${JSON.stringify(manifest.name)};
import type { DataPlugin, PluginView, FileViewerConstructor, FileViewerManifest, FileViewerModule, FileViewerRelease } from ${JSON.stringify(manifest.name)};
const viewer: FileViewerConstructor = class extends HTMLElement { file!: File; };
const viewerModule: FileViewerModule = { default: viewer };
const viewerManifest: FileViewerManifest = { name: "fixture", version: "1.0.0", type: "module", main: "viewer.js", dooc: { fileViewer: true } };
const release: FileViewerRelease = { name: viewerManifest.name, version: viewerManifest.version, url: "./fixture.zip", sha256: "0".repeat(64) };
// @ts-expect-error A viewer needs a File property.
const invalidViewer: FileViewerConstructor = class extends HTMLElement {};
const card: PluginView = { header: { title: "Hello" }, blocks: [{ type: "text", text: "World" }], collapsed: { blocks: [{ type: "context", items: ["Summary"] }] } };
const plugin: DataPlugin = {
    id: "example",
    matches: (url) => url.origin === "https://example.com",
    oauth: { authorizationUrl: "https://example.com/authorize", tokenUrl: "https://example.com/token", clientId: "client", scopes: ["read"], parseToken: parseOAuthToken },
    apiOrigins: ["https://example.com"],
    identifyUser: async () => ({ id: "alice", name: "Alice" }),
    read: async (resource, context) => {
        if (!resource) throw new PluginError(400, "Resource required");
        await context.request("https://example.com/data");
        return card;
    },
};
// @ts-expect-error A view requires structured blocks.
const invalid: PluginView = { header: { title: "Incomplete" } };
export default plugin;
`,
    );
    execFileSync(
        process.execPath,
        [
            join(root, "node_modules/typescript/bin/tsc"),
            "--noEmit",
            "--strict",
            "--module",
            "NodeNext",
            "--moduleResolution",
            "NodeNext",
            "--target",
            "ES2022",
            "check.ts",
        ],
        { cwd: consumer, stdio: "inherit" },
    );
    let status = 403;
    writeFileSync(
        join(consumer, "service.ts"),
        `export type { DataPlugin } from ${JSON.stringify(manifest.name)};\n`,
    );
    execFileSync(
        process.execPath,
        [
            join(root, "node_modules/typescript/bin/tsc"),
            "--noEmit",
            "--strict",
            "--target",
            "ES2022",
            "--module",
            "NodeNext",
            "--lib",
            "ES2022",
            "--types",
            "node",
            "--typeRoots",
            join(root, "node_modules/@types"),
            "service.ts",
        ],
        { cwd: consumer, stdio: "inherit" },
    );
    let calls = 0;
    const runtime = createPluginRuntime([
        {
            id: "example",
            matches: (url) => url.origin === "https://example.com",
            oauth: {
                authorizationUrl: "https://example.com/authorize",
                tokenUrl: "https://example.com/token",
                clientId: "client",
                scopes: ["read"],
            },
            apiOrigins: ["https://example.com"],
            identifyUser: async () => ({ id: "alice", name: "Alice" }),
            read: async () => {
                calls++;
                throw new sdk.PluginError(status, "Service denied access");
            },
        },
    ]);
    globalThis.fetch = async () => Response.json({ access_token: "fixture" });
    const session = runtime.createSession();
    const callback = "http://localhost:5179/api/plugins/callback/example";
    const url = new URL(runtime.connect(session, "example", callback));
    await runtime.callback(
        session,
        "example",
        callback,
        new URLSearchParams({ state: url.searchParams.get("state"), code: "fixture" }),
    );
    await assert.rejects(
        runtime.read(session, "example", "https://example.com/one"),
        (error) => isPluginError(error) && error.status === 403,
    );
    status = 401;
    await assert.rejects(
        runtime.read(session, "example", "https://example.com/two"),
        (error) => isPluginError(error) && error.status === 401,
    );
    await assert.rejects(
        runtime.read(session, "example", "https://example.com/three"),
        (error) => isPluginError(error) && error.status === 401,
    );
    assert.equal(calls, 2);
    console.log(`Plugin package verified: ${archive}\n${packed.integrity}`);
} finally {
    globalThis.fetch = originalFetch;
    rmSync(consumer, { recursive: true, force: true });
    rmSync(standalone, { recursive: true, force: true });
}
