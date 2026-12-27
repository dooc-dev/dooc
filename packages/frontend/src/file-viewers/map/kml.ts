import { kml } from "@tmcw/togeojson";
import type { MapFeature } from "./data.js";

export interface KmlNode {
    kind: "Document" | "Folder" | "Placemark" | "GroundOverlay" | "NetworkLink";
    name: string;
    visible: boolean;
    open: boolean;
    children: KmlNode[];
    index?: number;
}

function field(element: Element, key: string) {
    for (const child of element.children) {
        if (child.localName === key) return child.textContent?.trim() ?? "";
    }
    return "";
}

// The converter looks up unprefixed tag names. Normalize KML elements only
// in the detached XML document, leaving extension namespaces (e.g. gx) intact.
function unprefix(element: Element, namespace: string | null) {
    if (!element.prefix || element.namespaceURI !== namespace) return element;
    const plain = element.ownerDocument.createElementNS(namespace, element.localName);
    for (const attr of element.attributes) {
        plain.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    }
    while (element.firstChild) plain.append(element.firstChild);
    element.replaceWith(plain);
    return plain;
}

// A GeoJSON conversion alone loses Documents and can reorder overlays.
// Give each leaf a temporary ID so duplicate names and empty placemarks
// cannot shift geometry onto another branch.
export function kmlOutline(root: Element) {
    const tree: KmlNode[] = [];
    const leaves: KmlNode[] = [];
    let elements = 0;
    let groups = 0;
    function visit(parent: Element, depth: number, branch?: KmlNode[]) {
        if (depth > 64) throw new Error("KML nesting exceeds 64 levels.");
        elements += parent.children.length;
        if (elements > 300_000) throw new Error("The KML exceeds 300,000 elements.");
        for (const element of Array.from(parent.children)) {
            const child = unprefix(element, root.namespaceURI);
            const kind = child.localName;
            if (
                kind !== "Document" &&
                kind !== "Folder" &&
                kind !== "Placemark" &&
                kind !== "GroundOverlay" &&
                kind !== "NetworkLink"
            ) {
                visit(child, depth + 1);
                continue;
            }
            if (!branch) throw new Error(`Invalid KML ${kind} placement.`);
            const entry: KmlNode = {
                kind,
                name: (field(child, "name") || child.getAttribute("id") || kind).slice(0, 200),
                visible: !/^(0|false)$/i.test(field(child, "visibility")),
                open: !/^(0|false)$/i.test(field(child, "open")),
                children: [],
            };
            branch.push(entry);
            if (kind === "Document" || kind === "Folder") {
                if (++groups > 20_000) throw new Error("The KML exceeds 20,000 containers.");
                visit(child, depth + 1, entry.children);
            } else {
                if (leaves.length >= 20_000) throw new Error("The map exceeds 20,000 features.");
                child.setAttribute("id", String(leaves.length));
                leaves.push(entry);
                visit(child, depth + 1);
            }
        }
    }
    visit(root, 0, tree);
    return { tree, leaves };
}

export function kmlContent(xml: Document) {
    const { tree, leaves } = kmlOutline(xml.documentElement);
    const data = kml(xml);
    const byId = new Map(data.features.map((item) => [item.id, item]));
    data.features = leaves.map((node, index) => {
        const item = byId.get(String(index));
        if (!item) throw new Error("Missing KML feature.");
        if (item.properties?.visibility !== undefined) item.properties.visibility = node.visible;
        return item;
    });
    return { tree, leaves, data };
}

// Parent switches mask children without altering their own visibility flags.
export function applyVisibility(
    nodes: KmlNode[],
    features: MapFeature[],
    update?: (node: KmlNode, enabled: boolean, mixed: boolean) => void,
): number {
    let mapped = 0;
    let shown = 0;
    function visit(node: KmlNode, enabled: boolean) {
        const start = mapped;
        const before = shown;
        const visible = enabled && node.visible;
        const feature = node.index === undefined ? undefined : features[node.index];
        if (feature) {
            feature.hidden = !visible;
            mapped++;
            if (visible) shown++;
        }
        for (const child of node.children) visit(child, visible);
        const size = mapped - start;
        const count = shown - before;
        update?.(node, enabled && size > 0, count > 0 && count < size);
    }
    for (const node of nodes) visit(node, true);
    return shown;
}
