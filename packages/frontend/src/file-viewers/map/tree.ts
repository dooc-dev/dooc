import type { MapFeature } from "./data.js";
import { applyVisibility, type KmlNode } from "./kml.js";

export function mountTree(
    parent: HTMLElement,
    nodes: KmlNode[],
    features: MapFeature[],
    choose: (index: number) => void,
    repaint: () => void,
) {
    const host = document.createElement("div");
    host.className = "kml-tree";
    host.setAttribute("role", "region");
    host.setAttribute("aria-label", "KML contents");
    const count = document.createElement("span");
    count.className = "kml-count";
    const header = document.createElement("header");
    header.append("KML contents", count);
    const path = document.createElement("div");
    path.className = "kml-path";
    const rows = document.createElement("div");
    rows.className = "kml-rows";
    host.append(header, path, rows);
    const controls = new Map<KmlNode, HTMLInputElement>();
    const buttons: HTMLButtonElement[] = [];
    let current = -1;

    function row(node: KmlNode, depth: number) {
        const entry = document.createElement("div");
        entry.className = "kml-row";
        entry.dataset.kind = node.kind;
        entry.style.setProperty("--indent", `${Math.min(6, depth) * 13}px`);
        const visible = document.createElement("input");
        visible.type = "checkbox";
        visible.checked = node.visible;
        visible.setAttribute("aria-label", `Show ${node.name}`);
        visible.onchange = () => {
            node.visible = visible.checked;
            refresh();
            select(current, false);
            repaint();
        };
        controls.set(node, visible);
        entry.append(visible);
        const type = document.createElement("span");
        type.className = "kml-kind";
        type.textContent = node.kind;
        const index = node.index;
        if (node.kind === "Document" || node.kind === "Folder") {
            const group = document.createElement("details");
            group.open = node.open;
            group.dataset.name = node.name;
            const summary = document.createElement("summary");
            summary.title = node.name;
            summary.append(type, node.name);
            group.append(summary);
            for (const child of node.children) group.append(row(child, depth + 1));
            entry.append(group);
        } else {
            const button = document.createElement("button");
            button.type = "button";
            button.setAttribute("aria-label", node.name);
            button.append(type, node.name);
            button.title = node.name;
            if (index === undefined) {
                button.disabled = true;
                button.title = "No map geometry";
            } else {
                buttons[index] = button;
                button.onclick = () => choose(index);
            }
            entry.append(button);
        }
        return entry;
    }

    function refresh() {
        const total = applyVisibility(nodes, features, (node, enabled, mixed) => {
            const control = controls.get(node);
            if (control) {
                control.disabled = !enabled;
                control.indeterminate = mixed;
            }
        });
        count.textContent = `${total} of ${features.length} visible`;
    }

    function select(index: number, reveal: boolean) {
        const button = buttons[index];
        const feature = features[index];
        if (!button || !feature) return;
        buttons[current]?.removeAttribute("aria-current");
        current = index;
        button.setAttribute("aria-current", "true");
        const names = [feature.name];
        let group = button.closest("details");
        while (group) {
            if (group.dataset.name) names.unshift(group.dataset.name);
            if (reveal) group.open = true;
            group = group.parentElement?.closest("details") ?? null;
        }
        path.textContent = names.join(" › ") + (feature.hidden ? " (hidden)" : "");
        if (!reveal) return;
        // Reveal the row without moving the document containing the map.
        const box = button.getBoundingClientRect();
        const view = rows.getBoundingClientRect();
        if (box.top < view.top) rows.scrollTop += box.top - view.top;
        if (box.bottom > view.bottom) rows.scrollTop += box.bottom - view.bottom;
    }

    for (const node of nodes) rows.append(row(node, 0));
    refresh();
    parent.append(host);
    return { select };
}
