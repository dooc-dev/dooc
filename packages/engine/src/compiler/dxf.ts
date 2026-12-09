import { renderDxf } from "../core/dxf.js";
import { runInNewContext } from "./host.js";

// Bound conversion time for synchronous compilation.
export const dxfSvg = (source: string): string =>
    renderDxf(source, (render) => runInNewContext("render()", { render }, { timeout: 2000 }));
