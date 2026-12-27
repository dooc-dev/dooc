import { mountCanvas } from "./map/canvas.js";
import { type MapData, type MapFeature, readMap, readMapData } from "./map/data.js";
import { formatDistance, track } from "./map/geometry.js";
import { mountTree } from "./map/tree.js";
import { viewerTheme, watchViewerTheme } from "./theme.js";

const controls = `
<style>
${viewerTheme}
:host{display:block;min-width:0}
*{box-sizing:border-box}
output{display:block;color:var(--doc-fg,CanvasText);background:var(--doc-bg,Canvas);overflow-wrap:anywhere}
section{--edge:var(--doc-border,color-mix(in srgb,currentColor 16%,transparent));
    --accent:var(--doc-accent,LinkText);--quiet:var(--doc-fg-2,currentColor);
    display:flex;flex-direction:column;container-type:inline-size;min-width:0;border:1px solid var(--edge);border-radius:12px;
    overflow:hidden;font:500 13px/1.45 var(--font-sans,system-ui,sans-serif);font-variant-numeric:tabular-nums;
    background:var(--doc-bg,Canvas);color:var(--doc-fg,CanvasText);text-align:left}
canvas{display:block;flex-grow:1;width:100%;height:clamp(220px,50cqw,55vh);touch-action:none;cursor:grab;
    color:var(--accent);background:var(--doc-bg,Canvas)}
canvas:active{cursor:grabbing}
nav{display:flex;gap:5px;align-items:center;padding:7px 10px;border-top:1px solid var(--edge)}
select,button{border:0;background:none;color:inherit;cursor:pointer;font:inherit;border-radius:6px;height:32px}
.feature-visibility{display:flex;align-items:center;gap:8px;height:32px;padding-inline:5px;cursor:pointer}
.feature-picker{position:relative;min-width:0;flex:1}
.feature-picker::after{content:"";position:absolute;inset-inline-end:10px;top:11px;
    width:6px;height:6px;pointer-events:none;border-right:1px solid currentColor;
    border-bottom:1px solid currentColor;transform:rotate(45deg)}
select{appearance:none;width:100%;min-width:0;text-overflow:ellipsis;padding-inline:8px 26px;
    border:1px solid var(--doc-border-2,var(--edge));border-radius:5px;background:var(--doc-panel,Canvas)}
select:is(:hover,:focus-visible){background:var(--doc-panel-2,color-mix(in srgb,currentColor 7%,Canvas))}
button{display:grid;place-items:center;padding:0;width:32px;flex:none}
button:enabled:hover,summary:hover{background:color-mix(in srgb,currentColor 7%,transparent)}
button:enabled:active{background:color-mix(in srgb,var(--accent) 15%,transparent)}
button:disabled{cursor:default}
button svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.count{font-size:12px;color:var(--quiet);margin-inline:6px;white-space:nowrap}
.map-info{height:clamp(128px,16vh,152px);overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
.map-info,.kml-tree{border-top:1px solid var(--edge);color:var(--quiet);font-size:12px}
summary{padding:9px 13px;cursor:pointer;overflow-wrap:anywhere}
dl{display:grid;grid-template-columns:minmax(20%,auto) minmax(0,1fr);margin:0 13px 10px;
   gap:4px 14px;overflow-wrap:anywhere}
dt{font-weight:600}dd{margin:0}
small{display:block;padding:2px 13px 10px}
.overview{margin:0 13px 8px;line-height:1.7;color:var(--doc-fg,CanvasText)}
.properties[open] ~ :is(.profile,.overview),.profile:not([hidden]) ~ :is(.overview,small){display:none}
.profile{padding:0 14px}
.profile svg{display:block;width:100%;height:60px;color:var(--accent)}
.profile span{float:right}
.kml-tree{padding:10px 12px;display:flex;flex-direction:column;height:clamp(216px,32vh,300px)}
.kml-tree header{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;
    font-weight:650;color:var(--doc-fg,CanvasText)}
.kml-count,.kml-kind{font-weight:500;color:var(--quiet)}
.kml-path{padding:3px 0 8px;overflow-wrap:anywhere;max-height:46px;overflow:auto}
.kml-rows{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding-inline-start:5px;scroll-padding-block:5px}
.kml-row{position:relative}
.kml-row input{position:absolute;inset:8px auto auto var(--indent)}
.kml-row summary,.kml-row button{margin-left:calc(var(--indent) + 21px);
    width:calc(100% - var(--indent) - 21px);height:31px;padding:0 7px;
    white-space:nowrap;text-overflow:ellipsis;overflow:hidden;text-align:left;
    line-height:31px;border-radius:5px;color:var(--doc-fg,CanvasText)}
.kml-row summary{font-weight:600}
.kml-row button{display:block}
.kml-kind{float:right;font-size:11px;padding-left:6px}
.kml-row input:is(:disabled,:not(:checked)) + details > summary,
.kml-row input:is(:disabled,:not(:checked)) + button,.kml-row button:disabled{color:var(--quiet);font-style:italic}
.kml-row button[aria-current]{background:color-mix(in srgb,var(--accent) 15%,transparent);
    border-inline-start:3px solid var(--accent);padding-inline-start:4px;font-weight:700}
.kml-row button[aria-current]:hover{background:color-mix(in srgb,var(--accent) 22%,transparent)}
@media (forced-colors:active){
    section{--edge:CanvasText;--accent:Highlight;--quiet:CanvasText}
    canvas,.profile svg{color:LinkText}
    nav button,select{border:1px solid ButtonText}
    select{appearance:auto;padding-inline-end:6px}
    .feature-picker::after{display:none}
    .kml-row button[aria-current]{border-color:Highlight;text-decoration:underline}
    .kml-row button:disabled{color:GrayText}
    button:enabled:hover,select:hover,summary:hover{outline:1px solid Highlight;outline-offset:-1px}
}
[hidden]{display:none}
@container inline-preview (height > 0px){section{min-height:100%}canvas{height:144px}}
@container (max-width:360px){nav{padding:5px;gap:0}.count,.feature-visibility span{display:none}}
@container (max-width:280px){.kml-kind{display:none}}
</style>
<output role="status" data-preview-loading="map"><span>Loading map…</span></output>
<section hidden>
 <canvas tabindex="0" aria-label="Map. Drag to pan, scroll to zoom, click for properties. Use arrows, plus, minus or Home."></canvas>
 <nav aria-label="Map controls">
  <label class="feature-visibility"><input type="checkbox"><span>Show</span></label>
  <span class="feature-picker"><select aria-label="Feature"></select></span>
  <span class="count"></span>
  <button type="button" aria-label="Zoom in" title="Zoom in"><svg viewBox="0 0 24 24"><path d="M4 12h16M12 4v16"/></svg></button>
  <button type="button" aria-label="Zoom out" title="Zoom out"><svg viewBox="0 0 24 24"><path d="M4 12h16"/></svg></button>
  <button type="button" aria-label="Fit map" title="Fit map"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="3"/></svg></button>
 </nav>
 <div class="map-info">
  <details class="properties">
   <summary></summary>
   <dl></dl>
  </details>
  <div class="profile" hidden>
   <span></span>Elevation
   <svg viewBox="0 0 500 64" preserveAspectRatio="none" aria-hidden="true">
    <path stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" fill="none" />
   </svg>
  </div>
  <div class="overview"><strong></strong><br><span></span></div>
  <small>Offline map · Natural Earth coastlines at regional scales</small>
 </div>
</section>`;

function part<T extends HTMLElement = HTMLElement>(root: ShadowRoot, selector: string) {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Missing map control ${selector}.`);
    return element;
}

function describe(root: ShadowRoot, feature: MapFeature, kml: boolean) {
    const { length, min, max, profile } = track(feature);
    const chart = part(root, ".profile");
    chart.hidden = !length || !profile.some((point) => !point.start);
    if (!chart.hidden) {
        part(root, ".profile span").textContent = `${Math.round(min)}–${Math.round(max)} m`;
        const path = profile.map((point) => {
            const x = ((point.distance / length) * 500).toFixed(2);
            const y =
                min === max ? 32 : (60 - ((point.elevation - min) / (max - min)) * 56).toFixed(2);
            return `${point.start ? "M" : "L"}${x} ${y}`;
        });
        chart.querySelector("path")?.setAttribute("d", path.join(""));
    }

    const list = part(root, "dl");
    list.replaceChildren();
    function property(key: string, value: string) {
        const term = document.createElement("dt");
        term.textContent = key;
        const detail = document.createElement("dd");
        detail.textContent = value.length > 1024 ? `${value.slice(0, 1024)}…` : value;
        list.append(term, detail);
    }
    const shape = feature.shapes[0];
    const point = shape?.paths[0]?.[0];
    part(root, ".overview strong").textContent = shape?.kind ?? feature.name;
    const geometry = part(root, ".overview span");
    geometry.textContent = "";
    const summary = ["Properties"];
    if (length) summary.push(formatDistance(length));
    if (point) {
        const coordinates = `${point.lat.toFixed(5)}°, ${point.lon.toFixed(5)}°`;
        const single = shape?.kind === "Point";
        geometry.textContent = `${single ? "" : "Start at "}${coordinates}`;
        if (single && point.elevation !== undefined) property("Elevation", `${point.elevation} m`);
        property("Latitude, longitude", coordinates);
    }
    part(root, ".properties summary").textContent = summary.join(" · ");
    for (const [key, value] of Object.entries(feature.properties).slice(0, 100)) {
        if (key === "coordinateProperties" || value === undefined) continue;
        if (key === "visibility" && kml) {
            property("File visibility", value ? "Shown" : "Hidden");
            continue;
        }
        try {
            property(key, typeof value === "string" ? value : JSON.stringify(value));
        } catch {
            property(key, "Property is too deeply nested to display.");
        }
    }
}

function show(root: ShadowRoot, { features, tree }: MapData, signal: AbortSignal) {
    const select = part<HTMLSelectElement>(root, "select");
    const options = document.createDocumentFragment();
    for (const feature of features) {
        const option = document.createElement("option");
        option.textContent = feature.name;
        options.append(option);
    }
    select.append(options);
    select.selectedIndex = Math.max(
        0,
        features.findIndex((feature) => !feature.hidden),
    );
    const map = mountCanvas(
        part(root, "canvas"),
        features,
        (index) => {
            select.selectedIndex = index;
            update(false);
            part<HTMLDetailsElement>(root, ".properties").open = true;
        },
        signal,
    );
    const visibility = part<HTMLInputElement>(root, ".feature-visibility input");
    if (tree) part(root, ".feature-visibility").remove();
    else {
        visibility.onchange = () => {
            const feature = features[select.selectedIndex];
            if (!feature) return;
            feature.hidden = !visibility.checked;
            map.paint();
        };
    }
    const contents = tree
        ? mountTree(
              part(root, "section"),
              tree,
              features,
              (index) => {
                  select.selectedIndex = index;
                  update(true);
              },
              map.paint,
          )
        : undefined;
    function update(focus: boolean, reveal = true) {
        const index = select.selectedIndex;
        const feature = features[index];
        if (!feature) return;
        part(root, ".count").textContent = `${index + 1} / ${features.length}`;
        if (!tree) {
            visibility.checked = !feature.hidden;
            visibility.title = `Show ${feature.name}`;
            visibility.setAttribute("aria-label", visibility.title);
        }
        describe(root, feature, !!tree);
        part(root, ".map-info").scrollTop = 0;
        contents?.select(index, reveal);
        map.select(index, focus && !feature.hidden);
    }
    select.onchange = () => update(true);
    part(root, '[aria-label="Zoom in"]').onclick = () => map.zoom(2);
    part(root, '[aria-label="Zoom out"]').onclick = () => map.zoom(0.5);
    part(root, '[aria-label="Fit map"]').onclick = () => map.fit();
    update(false, false);
    return map.theme;
}

export default class MapViewer extends HTMLElement {
    declare file: File;
    private controller?: AbortController;

    static async matches(file: File) {
        try {
            await readMap(file);
            return true;
        } catch {
            return false;
        }
    }

    async connectedCallback() {
        const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
        this.controller?.abort();
        const controller = new AbortController();
        this.controller = controller;
        root.innerHTML = controls;
        const status = part(root, "output");
        const panel = part(root, "section");
        let theme: ((dark: boolean) => void) | undefined;
        watchViewerTheme(this, controller.signal, (dark) => {
            // Resolve the OS preference for standalone hosts without an explicit scheme.
            const scheme = dark ? "dark" : "light";
            panel.style.colorScheme = scheme;
            status.style.colorScheme = scheme;
            theme?.(dark);
        });
        try {
            const data = await readMapData(this.file);
            if (controller.signal.aborted) return;
            panel.hidden = false;
            theme = show(root, data, controller.signal);
            theme(panel.style.colorScheme === "dark");
            status.remove();
        } catch (error) {
            if (controller.signal.aborted) return;
            // Parsing errors still track theme changes. Stop partially mounted renderers.
            if (!panel.hidden) controller.abort();
            status.textContent =
                error instanceof Error ? error.message : "Could not display this map.";
            panel.remove();
        }
    }
    disconnectedCallback() {
        this.controller?.abort();
        this.shadowRoot?.replaceChildren();
    }
}
