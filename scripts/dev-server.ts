import { parseApplicationOptions, runApplication } from "../packages/server/src/application.js";
import { demoOriginPath } from "./dev-git-origin.mjs";

const [product, project, port, ...flags] = process.argv.slice(2);
if ((product !== "editor" && product !== "reader") || !project || !port)
    throw new Error("Expected editor or reader, a development workspace and port");
// A workspace with the demo origin gets its local pull-request provider. Other remotes,
// such as GitHub, keep their own.
const plugins = demoOriginPath(project)
    ? "./scripts/dev-plugins.mjs"
    : "./sample/examples/reader-plugins/index.mjs";
const options = parseApplicationOptions(product, [
    project,
    "--port",
    port,
    "--reader-plugins",
    plugins,
    ...flags,
]);
if (!options) throw new Error("Missing development options");
const running = await runApplication(options, true);
for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => void running.close());
