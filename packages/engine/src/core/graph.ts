// SoT for the content dialect `graphth` (node / edge DSL) — DSL parsing / graph model /
// deterministic layout. Browser-safe. html.ts owns the markup (SVG); this module returns only the
// semantics and the geometry computed with Dagre (= every consumer gets the same picture via
// docHtml).
//
// DSL (written inside a graphth fenced code block):
//     [<id>]: <label> @<region>   node declaration (label / region optional; one region per node)
//     [<id>] @<region>            label omitted = the id is displayed as-is
//     [a] -> [b]                  edge (solid, directed = dependency / flow)
//     [a] --> [b]                 edge (dashed, directed = optional / async)
//     [a] -- [b]                  edge (undirected = no arrow)
//     [a] -> [b] -> [c]           chain (expands to 2 edges; can't take a label)
//     [a] -> [b]: <label>         edge label (faint text beside the line)
//     # <text>                    comment (leading `#`; not rendered)
//
// **Ids are always wrapped in `[...]`**. The brackets are the delimiter, so an id may contain any
// character except `]` (hyphenated real names like `[web-app-v2]` can be written as-is).
// Whitespace around arrows is optional. A region is a single tag attached to a node and needs no
// declaration line (frames appear in order of first occurrence). The frame label is the region
// name itself (Japanese allowed, no whitespace). A node without a region becomes a standalone
// group with no frame (= `model.regions` partitions all nodes). References to undeclared nodes /
// duplicate declarations / self-loops / lines readable as neither node nor edge are all
// validation errors (= cannot be distributed) (picked up by dialect.ts).
//
// Placement (SoT for layoutGraph): regions go into Dagre's compound graph as parents and nodes as
// children. Directed edges flow left→right (`rankdir: LR`); region frames use the parent bounds
// computed by Dagre as-is. Undirected edges have no rank, so they are left out of the layout input
// and drawn between the placed nodes by our own router (routeGraphEdges).
import {
    type EdgeLabel as DagreEdgeLabel,
    type GraphLabel as DagreGraphLabel,
    type NodeLabel as DagreNodeLabel,
    default as dagre,
} from "@dagrejs/dagre";
import { compute, EngineError } from "./compute.js";
import { hashId, round1, textW } from "./graph-common.js";

/** Edge kind = line style. solid / dashed are directed (with arrow); undirected has no arrow. */
export const GRAPH_EDGE_KINDS = ["solid", "dashed", "undirected"] as const;
export type GraphEdgeKind = (typeof GRAPH_EDGE_KINDS)[number];

/** A single node. If label is omitted, the id is used as the label. No region = not in a frame. */
export interface GraphNode {
    id: string;
    label: string;
    region?: string;
}

export interface GraphEdge {
    from: string;
    to: string;
    kind: GraphEdgeKind;
    label?: string;
}

/**
 * Group = one frame. With label = a region (the nodes tagged with that name; drawn as a dashed
 * frame + heading); without label = a standalone group of one node that has no region (no frame
 * drawn). regions partitions all nodes, ordered by first occurrence in the source (= vertical
 * stacking order within a band).
 */
export interface GraphRegion {
    label?: string;
    nodes: string[];
}

export interface GraphModel {
    nodes: GraphNode[];
    edges: GraphEdge[];
    regions: GraphRegion[];
}

/** Error with a DSL line number (0-indexed, relative to the start of the DSL). */
export interface GraphParseError {
    line: number;
    message: string;
}

export interface GraphParseResult {
    model: GraphModel;
    errors: GraphParseError[];
}

/**
 * Node / edge DSL → graph model + errors. The model is returned as a partial result even when
 * there are errors (so the preview can show "validation errors + as much as can be drawn" at once).
 */
export const parseGraphSource = (source: string): GraphParseResult => {
    const [result] = compute<GraphParseResult[]>("graph", [source]);
    if (!result?.model || !Array.isArray(result.errors))
        throw new EngineError("response", "Invalid graph");
    return result;
};

/** model → deterministic short id (namespace for SVG classes / marker ids). */
export const graphUid = (model: GraphModel): string => hashId(JSON.stringify(model));

/* ---------------------------------------------------------------- layout ---- */

export interface GraphLayoutNode {
    id: string;
    /** Index into model.nodes (key for linked hover highlighting). */
    index: number;
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    /** Label baseline y / center x (the renderer places it with text-anchor=middle). */
    baseline: number;
    textX: number;
    /** Corner radius of the box. */
    radius: number;
}

export interface GraphLayoutRegion {
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    /** Member node ids (declaration order). */
    members: string[];
}

export interface GraphLayoutEdge {
    /** Node index (an index into model.nodes, not into GraphLayout.nodes). */
    from: number;
    to: number;
    kind: GraphEdgeKind;
    /** SVG path d (3 orthogonal segments, rounded corners). */
    d: string;
    label?: string;
    labelX?: number;
    labelY?: number;
    /** Label alignment — centered above a straight line; right of the vertical leg if bent. */
    labelAnchor?: "middle" | "start";
}

export interface GraphLayout {
    width: number;
    height: number;
    regions: GraphLayoutRegion[];
    nodes: GraphLayoutNode[];
    edges: GraphLayoutEdge[];
    /** Baseline y of the legend (only when there are dashed / undirected edges). */
    legendY?: number;
}

/**
 * Legend text (shown only when there are dashed / undirected edges). html.ts places the
 * markup, but layout also needs the text length to keep the canvas at least this wide (= so the
 * text isn't cut off on a narrow graph), so the text is declared here, in one place.
 */
export const GRAPH_LEGEND =
    "Solid = dependency / dashed = optional or async / no arrow = undirected / hover to highlight related edges";

// Geometry constants (px). Font metrics can't be measured, so widths are textW estimates
// (= deterministic).
const M = {
    nodeH: 40,
    minW: 128,
    padX: 14,
    /** Gap between nodes stacked in the same column. */
    gapY: 20,
    /** Gap between Dagre ranks (along the arrow direction). */
    gapBandX: 60,
    /** Minimum gap between nodes / regions that Dagre places in the same rank. */
    gapRegionY: 40,
    framePad: 13,
    frameLabelH: 22,
    margin: 16,
    corner: 7,
    radius: 10,
    legendH: 24,
    /** How far the text baseline sits below the box center (assumes a font of about 12.5px). */
    baselineDrop: 4.5,
    /** Max center-x difference for vertically stacked boxes to be joined directly. */
    verticalEps: 8,
} as const;

/** Left edge of the legend / group labels (used by the renderer). */
export const GRAPH_LAYOUT_MARGIN = M.margin;
/** Minimum gap between groups stacked in the same band (tests use it to check non-overlap). */
export const GRAPH_GAP_REGION_Y = M.gapRegionY;
/** Height / padding of a group frame's label area (tests use it to derive the "label top"). */
export const GRAPH_FRAME_LABEL_H = M.frameLabelH;
export const GRAPH_FRAME_PAD = M.framePad;

/**
 * Graph model → deterministic layout. Dagre's compound graph computes node / region positions and
 * sizes. Edges are then routed between the placed boxes by routeGraphEdges, which keeps the
 * per-kind SVG representation and the hover indices. The Dagre graph is built in model
 * declaration order, so the same input always yields the same coordinates.
 */
export const layoutGraph = (model: GraphModel): GraphLayout => {
    const indexOf = new Map(model.nodes.map((n, i) => [n.id, i]));
    const measured = model.nodes.map((n) => ({
        w: Math.max(M.minW, Math.ceil(textW(n.label, 12.5 / 12) + M.padX * 2)),
        h: M.nodeH,
    }));
    const graph = new dagre.graphlib.Graph<DagreGraphLabel, DagreNodeLabel, DagreEdgeLabel>({
        compound: true,
        multigraph: true,
    })
        .setGraph({
            rankdir: "LR",
            nodesep: M.gapRegionY,
            edgesep: M.gapY,
            ranksep: M.gapBandX,
            marginx: M.margin,
            marginy: M.margin,
            acyclicer: "greedy",
            ranker: "network-simplex",
        })
        .setDefaultEdgeLabel(() => ({}));

    // Internal parent id that can't collide with DSL node ids: the source can't contain NUL, so the
    // prefix acts as a namespace.
    const parentId = (regionIndex: number): string => `\0region:${regionIndex}`;
    model.regions.forEach((region, ri) => {
        if (region.label == null || region.label === "") {
            return;
        }
        graph.setNode(parentId(ri), {
            width: Math.max(1, Math.ceil(textW(region.label, 11.5 / 12) + 8)),
            height: M.frameLabelH,
            label: region.label,
        });
    });

    model.nodes.forEach((node, i) => {
        const size = measured[i] ?? { w: M.minW, h: M.nodeH };
        graph.setNode(node.id, { width: size.w, height: size.h, label: node.label });
    });
    model.regions.forEach((region, ri) => {
        if (region.label == null || region.label === "") {
            return;
        }
        for (const id of region.nodes) {
            if (indexOf.has(id)) {
                graph.setParent(id, parentId(ri));
            }
        }
    });
    model.edges.forEach((edge, i) => {
        // Don't give undirected edges a one-sided rank. At draw time they are connected between the
        // placed nodes like any other edge.
        if (edge.kind === "undirected" || !indexOf.has(edge.from) || !indexOf.has(edge.to)) {
            return;
        }
        graph.setEdge(
            edge.from,
            edge.to,
            {
                minlen: 1,
                weight: edge.kind === "solid" ? 2 : 1,
                ...(edge.label == null
                    ? {}
                    : {
                          width: Math.ceil(textW(edge.label, 10.5 / 12) + 8),
                          height: 16,
                      }),
            },
            `edge:${i}`,
        );
    });
    dagre.layout(graph);

    const nodes: GraphLayoutNode[] = model.nodes.flatMap((node, i) => {
        const size = measured[i];
        const placed = graph.node(node.id);
        if (size == null || placed?.x == null || placed.y == null) {
            return [];
        }
        const x = round1(placed.x - size.w / 2);
        const y = round1(placed.y - size.h / 2);
        return [
            {
                id: node.id,
                index: i,
                label: node.label,
                x,
                y,
                w: size.w,
                h: size.h,
                baseline: round1(y + size.h / 2 + M.baselineDrop),
                textX: round1(x + size.w / 2),
                radius: M.radius,
            },
        ];
    });
    const regions: GraphLayoutRegion[] = model.regions.flatMap((region, ri) => {
        if (region.label == null || region.label === "") {
            return [];
        }
        const placed = graph.node(parentId(ri));
        if (
            placed?.x == null ||
            placed.y == null ||
            placed.width == null ||
            placed.height == null
        ) {
            return [];
        }
        return [
            {
                label: region.label,
                x: round1(placed.x - placed.width / 2),
                y: round1(placed.y - placed.height / 2),
                w: round1(placed.width),
                h: round1(placed.height),
                members: region.nodes,
            },
        ];
    });

    const edges = routeGraphEdges(nodes, model.edges);

    const hasLegend = model.edges.some((e) => e.kind !== "solid");
    const graphWidth = graph.graph().width ?? 0;
    const graphHeight = graph.graph().height ?? 0;
    const width = Math.max(
        M.minW + M.margin * 2,
        // With a legend, always reserve enough width for its text (so it isn't clipped on graphs
        // with few nodes).
        hasLegend ? Math.ceil(M.margin * 2 + textW(GRAPH_LEGEND, 10.5 / 12)) : 0,
        Math.ceil(graphWidth),
        Math.ceil(nodes.reduce((w, n) => Math.max(w, n.x + n.w), 0) + M.margin),
    );
    const legendY = hasLegend ? graphHeight + M.legendH - 8 : undefined;
    const height = Math.ceil(graphHeight + (hasLegend ? M.legendH : 0));

    return {
        width,
        height,
        regions,
        nodes,
        edges,
        ...(legendY == null ? {} : { legendY }),
    };
};

/**
 * Boxes + edges → routes. A pure function so that layout (at build time) and a future interactive
 * UI that moves boxes share the same rules (= a single SoT for how edges are drawn).
 */
export const routeGraphEdges = (
    boxes: readonly GraphLayoutNode[],
    edges: readonly GraphEdge[],
): GraphLayoutEdge[] => {
    if (!edges.length) return [];
    const position = new Map(boxes.map((box, i) => [box.id, i]));
    const valid = edges.flatMap((edge) => {
        const from = position.get(edge.from),
            to = position.get(edge.to);
        return from === undefined || to === undefined ? [] : [{ from, to, edge }];
    });
    type Path = Required<Pick<GraphLayoutEdge, "d" | "labelX" | "labelY" | "labelAnchor">>;
    const paths = compute<Path[]>(
        "graphRoutes",
        {
            corner: M.corner,
            verticalEps: M.verticalEps,
            boxes: boxes.map(({ x, y, w, h }) => [x, y, w, h]),
            edges: valid.map(({ from, to }) => [from, to]),
        },
        undefined,
        (paths) => {
            if (
                paths.length !== valid.length ||
                !paths.every(
                    (path) =>
                        typeof path.d === "string" &&
                        Number.isFinite(path.labelX) &&
                        Number.isFinite(path.labelY) &&
                        (path.labelAnchor === "start" || path.labelAnchor === "middle"),
                )
            )
                throw new EngineError("response", "Invalid graph routes");
        },
    );
    return valid.map(({ from, to, edge }, i) => {
        const { d, labelX, labelY, labelAnchor } = paths[i] as Path;
        return {
            from: (boxes[from] as GraphLayoutNode).index,
            to: (boxes[to] as GraphLayoutNode).index,
            kind: edge.kind,
            d,
            ...(edge.label == null ? {} : { label: edge.label, labelX, labelY, labelAnchor }),
        };
    });
};
