import { getCompositeCanvas, getLayerCanvas, type Layer } from "ag-psd";
import { ArtworkViewer, artworkStyle, backgrounds, part } from "./artwork.js";
import { checkBitmap, type LayerNode, openPsd } from "./psd/document.js";

const controls = `
<style>
  ${artworkStyle}
  .workspace{display:grid;grid-template-columns:minmax(0,1fr) clamp(224px,34%,270px)}
  .stage{overflow:auto}
  canvas{width:100%;height:100%;object-fit:contain}
  .actual canvas{width:auto;height:auto;margin:auto}
  aside{display:flex;flex-direction:column;min-width:0;height:clamp(200px,54cqw,65vh);
    padding:6px;border-left:1px solid var(--edge);gap:4px}
  .heading,aside button,label{display:flex;gap:6px;align-items:center}
  .heading{justify-content:space-between;padding:2px 7px}
  label{font-size:12px;cursor:pointer;min-height:26px}
  input{margin:0;cursor:pointer}
  label:hover{text-decoration:underline}
  .tree{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;border-top:1px solid var(--edge);padding-top:4px}
  aside button{text-align:left;width:100%}
  summary{font-weight:650;cursor:pointer;padding:7px 8px;list-style-position:inside;border-radius:6px}
  summary,aside span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .branch{margin-left:13px;padding-left:3px;border-left:1px solid var(--edge)}
  small{font-size:11px;color:var(--muted);margin-left:auto}
  aside:has(input:not(:checked)) [data-hidden]{display:none}
  .meta{height:38px;white-space:normal;overflow-wrap:anywhere;font-size:12px;overflow:auto}
  .meta strong{display:block;font-size:13px}
  nav button{min-width:62px}
  @container(max-width:580px){
    .workspace{display:block}aside{height:clamp(220px,32vh,280px);border-left:0;border-top:1px solid var(--edge)}
    .meta{flex-basis:100%;height:54px}nav{gap:3px}
  }
</style>
<section>
  <div class="workspace">
    <div class="stage"></div>
    <aside aria-label="Layers">
      <div class="heading"><strong>Layers</strong><label><input type="checkbox" checked>Show hidden</label></div>
      <button type="button">Composite</button>
      <div class="tree"></div>
    </aside>
  </div>
  <nav aria-label="Photoshop controls">
    <div class="meta" aria-live="polite"><strong></strong><span></span></div>
    <button type="button" aria-pressed="false" title="Show actual size">100%</button>
    ${backgrounds}
  </nav>
</section>`;

function layerType(layer: Layer) {
    if (layer.text) return "Text";
    if (layer.placedLayer) return "Smart object";
    if (layer.adjustment) return "Adjustment";
    if (layer.vectorFill) return "Shape";
    return "Layer";
}

function description(layer: Layer) {
    const opacity = Math.round((layer.opacity ?? 1) * 100);
    return `${layerType(layer)} · X ${layer.left ?? 0}, Y ${layer.top ?? 0} · ${layer.blendMode ?? "normal"} · ${opacity}% opacity`;
}

export default class PhotoshopViewer extends ArtworkViewer {
    readonly kind = "psd";
    async mount(root: ShadowRoot, signal: AbortSignal) {
        const { document: psd, nodes, layers, groups, hasHidden } = await openPsd(this.file);
        if (signal.aborted) return;
        root.innerHTML = controls;
        const stage = part(root, ".stage");
        const list = part(root, "aside");
        const composite = part<HTMLButtonElement>(root, "aside > button");
        const filter = part<HTMLInputElement>(root, "input");
        const title = part(root, ".meta strong");
        const metadata = part(root, ".meta span");
        const zoom = part(root, "nav button");
        zoom.onclick = () => {
            zoom.setAttribute("aria-pressed", String(stage.classList.toggle("actual")));
        };
        const counts = [
            `${psd.bitsPerChannel} bit`,
            `${layers} layer${layers === 1 ? "" : "s"}`,
            `${groups} group${groups === 1 ? "" : "s"}`,
        ].join(" · ");
        function select(button: HTMLButtonElement, node?: LayerNode, path: string[] = []) {
            list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
            button.setAttribute("aria-pressed", "true");
            stage.replaceChildren();
            const layer = node?.layer;
            const label = layer ? layer.name || "Untitled" : "Composite";
            title.textContent = [...path, label].join(" › ");
            const details = node ? `${description(node.layer)} · ${node.visibility}` : counts;
            metadata.textContent = details;
            try {
                if (layer) {
                    checkBitmap(
                        (layer.right ?? 0) - (layer.left ?? 0),
                        (layer.bottom ?? 0) - (layer.top ?? 0),
                        psd.bitsPerChannel,
                    );
                }
                const canvas = layer ? getLayerCanvas(layer) : getCompositeCanvas(psd);
                if (!canvas) throw new Error("No saved pixels to preview.");
                canvas.setAttribute("aria-label", label);
                stage.append(canvas);
                metadata.textContent = `${canvas.width} × ${canvas.height} · ${details}`;
            } catch (error) {
                const message = document.createElement("output");
                message.className = "error";
                message.setAttribute("role", "status");
                message.textContent =
                    error instanceof Error ? error.message : "Cannot decode pixels.";
                stage.append(message);
            }
        }
        function populate(parent: HTMLElement, entries: LayerNode[], path: string[]) {
            for (const node of entries) {
                const { layer, children, visibility } = node;
                const label = layer.name || "Untitled";
                const row = document.createElement(children ? "details" : "button");
                const heading = children ? document.createElement("summary") : row;
                heading.title = `${label} · ${visibility}`;
                const name = document.createElement("span");
                name.textContent = label;
                heading.append(name);
                if (visibility !== "Visible") {
                    row.dataset.hidden = "";
                    heading.setAttribute("aria-description", visibility);
                    const badge = document.createElement("small");
                    badge.setAttribute("aria-hidden", "true");
                    badge.textContent = " Hidden";
                    heading.append(badge);
                }
                if (row instanceof HTMLButtonElement) {
                    row.type = "button";
                    row.setAttribute("aria-pressed", "false");
                    row.onclick = () => select(row, node, path);
                } else if (children) {
                    row.open = layer.opened !== false;
                    const branch = document.createElement("div");
                    if (path.length < 6) branch.className = "branch";
                    populate(branch, children, [...path, label]);
                    row.append(heading, branch);
                }
                parent.append(row);
            }
        }
        part(root, "label").hidden = !hasHidden;
        filter.onchange = () => {
            if (!filter.checked && list.querySelector('[data-hidden][aria-pressed="true"]'))
                select(composite);
        };
        composite.onclick = () => select(composite);
        populate(part(root, ".tree"), nodes, []);
        select(composite);
    }
}
