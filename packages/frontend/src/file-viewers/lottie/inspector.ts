import type { Layer } from "./layers.js";

export const inspectorStyle = `
  .layers:not([hidden]){display:grid}
  .layers{--row:192px;grid-template-columns:1fr 1fr;grid-template-rows:35px var(--row);
    border-top:1px solid var(--edge);background:var(--tint)}
  .layers details{grid-area:1 / 1 / -1 / -1;min-width:0}
  .layers summary{cursor:pointer;height:35px;padding:8px 12px;font-weight:650}
  .layers summary span{float:right;font-size:12px;font-weight:500;color:var(--muted)}
  .tree,.properties{min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain;border-top:1px solid var(--edge)}
  .tree{padding:6px;width:50%;height:var(--row)}
  .tree [role=group]{margin-inline-start:8px;padding-inline-start:5px;border-inline-start:1px solid var(--edge)}
  .tree [role=group] [role=group] [role=group] [role=group]{margin-inline-start:0;padding-inline-start:1px}
  .row{display:flex;align-items:center}
  .row button{min-width:0}
  .row .expand{width:28px;flex:none;padding:0;font-size:15px}
  .expand[aria-expanded=true]{transform:rotate(90deg)}
  .row .layer{flex:1;display:flex;align-items:center;gap:6px;text-align:left}
  .row .layer:only-child{margin-inline-start:28px}
  .layer span,.layer small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .layer small{font-size:11px;color:var(--muted);margin-inline-start:auto;flex-shrink:2}
  .properties{grid-area:2 / 2;z-index:1;padding:10px 14px;background:var(--doc-panel,Canvas);border-left:1px solid var(--edge);
    overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
  details:not([open]) + .properties{grid-area:2 / 1 / -1 / -1;border-left:0}
  .properties strong{display:block;font-size:14px}
  .properties p{margin:2px 0 6px;color:var(--muted);font-size:12px}
  .properties dl{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;margin:0;font-size:12px}
  .properties dt{color:var(--muted)}
  .properties dd{margin:0}
  .properties button{padding:3px 7px;min-height:26px;text-decoration:underline;overflow-wrap:anywhere;
    margin-inline-start:-7px;text-align:left}
  @container(max-width:480px){
    .layers{--row:clamp(126px,18vh,155px);grid-template-columns:minmax(0,1fr);grid-template-rows:35px repeat(2,var(--row))}
    .tree{width:100%}
    .properties{grid-area:3 / 1;border-left:0}
  }
`;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(label: string, action: () => void) {
    const control = element("button");
    control.type = "button";
    control.setAttribute("aria-label", label);
    control.onclick = action;
    return control;
}

export function showLayers(panel: HTMLElement, layers: Layer[], name: string, fps: number) {
    panel.hidden = !layers.length;
    if (panel.hidden) return;
    const summary = element("summary", "Layers");
    const list = element("details");
    list.open = true;
    const tree = element("div");
    tree.className = "tree";
    tree.setAttribute("role", "group");
    tree.setAttribute("aria-label", "Composition layers");
    const info = element("div");
    info.className = "properties";
    info.setAttribute("role", "region");
    info.setAttribute("aria-label", "Layer details");
    list.append(summary, tree);
    panel.replaceChildren(list, info);
    let selected: HTMLButtonElement | undefined;

    // Mount a composition only when opened. Reused assets have independent rows and selection.
    function addRows(host: HTMLElement, items: Layer[], path: string) {
        const buttons = new Map<Layer, HTMLButtonElement>();
        for (const layer of items) {
            const row = element("div");
            row.className = "row";
            const pick = button(layer.name, () => {
                selected?.setAttribute("aria-pressed", "false");
                selected = pick;
                pick.setAttribute("aria-pressed", "true");
                const heading =
                    layer.index === undefined ? layer.type : `${layer.type} #${layer.index}`;
                const fields = element("dl");
                const detail = (key: string, value: string | HTMLElement) => {
                    const cell = element("dd");
                    cell.append(value);
                    fields.append(element("dt", key), cell);
                };
                detail("In / out", `${layer.inPoint ?? "–"} / ${layer.outPoint ?? "–"} frames`);
                detail("Start", `${layer.start} frames`);
                detail("Timing", layer.remapped ? "Time remapped" : `${layer.stretch}× stretch`);
                if (layer.asset) detail("Asset", layer.asset);
                if (layer.parent) {
                    const parent = layer.parent;
                    const link = button(`Select parent ${parent.name}`, () => {
                        list.open = true;
                        const target = buttons.get(parent);
                        target?.click();
                        target?.focus();
                    });
                    link.textContent = parent.name;
                    detail("Parent", link);
                }
                info.replaceChildren(
                    element("strong", layer.name),
                    element("p", `${path} / ${heading}${layer.hidden ? " · Hidden" : ""}`),
                    fields,
                );
                info.scrollTop = 0;
            });
            pick.className = "layer";
            pick.setAttribute("aria-pressed", "false");
            pick.title = layer.name;
            pick.append(
                element("span", layer.name),
                element("small", layer.hidden ? "Hidden" : layer.type),
            );
            buttons.set(layer, pick);
            row.append(pick);
            host.append(row);

            const children = layer.children;
            if (children?.length) {
                const group = element("div");
                group.setAttribute("role", "group");
                group.setAttribute("aria-label", `Layers in ${layer.name}`);
                group.hidden = true;
                const toggle = button(`Expand ${layer.name}`, () => {
                    if (!group.hasChildNodes()) addRows(group, children, `${path} / ${layer.name}`);
                    group.hidden = !group.hidden;
                    toggle.setAttribute("aria-expanded", String(!group.hidden));
                    toggle.setAttribute(
                        "aria-label",
                        `${group.hidden ? "Expand" : "Collapse"} ${layer.name}`,
                    );
                    if (group.hidden && selected && group.contains(selected)) pick.click();
                });
                toggle.setAttribute("aria-expanded", "false");
                toggle.className = "expand";
                toggle.textContent = "▸";
                row.prepend(toggle);
                host.append(group);
            }
            if (!selected) pick.click();
        }
    }
    const count = (items: Layer[]): number =>
        items.reduce((total, layer) => total + 1 + (layer.children ? count(layer.children) : 0), 0);
    const total = count(layers);
    summary.append(element("span", `${total} ${total === 1 ? "layer" : "layers"} · ${fps} fps`));
    addRows(tree, layers, name);
}
