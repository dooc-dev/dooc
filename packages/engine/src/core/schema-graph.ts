// SoT for the content dialect `schemath` (table DSL) — DSL parse / graph model / deterministic
// layout. Browser-safe (no dependencies). html.ts owns the markup (SVG); this module returns only
// semantics and geometry (= every consumer gets the same picture via docHtml).
//
// DSL inside a `schemath` code fence or a .schemath file:
//     ### <label>                group boundary (labeled = frame + heading on the graph;
//                                unlabeled only splits columns)
//     <table>:                   table declaration (the following indented lines are its body)
//       <field>: pk              primary key
//       <field>: fk(<table>)     reference (polymorphic = union `fk(a|b)` = multiple edges)
//       <field>: fk[](<table>)   array of references (1:N, drawn dashed)
//       <field>: string          scalar (types are the closed set SCHEMA_SCALAR_TYPES)
//       <field>: enum("a"|"b")   enum (display label joins the values with `|`; quoted strings
//                                and bare tokens are both allowed)
//       <field>: "a"|"b"         enum shorthand (only a union whose tokens are all quoted
//                                strings; same as `enum(...)`)
//     pk(<field>, <field>, ...)  composite primary key (2+ columns; may be written before or
//                                after the field lines; `pk` is shown alongside in type labels)
//       unique(<field>, ...)     unique constraint (inside the table, at field-line position;
//                                unqualified is fine. The qualified form `<table>.<field>` is
//                                also allowed but must match the enclosing table)
//       <note>                   a line without ":" = a note on that table (faint, no edges)
//     // comment                source comment to end of line (not shown in the diagram)
//     /* comment */             may span lines; not treated as a comment inside strings
//     unique(<table>.<field>, ...) unique constraint (outside the table, at line start, same
//                                column as table declarations. Qualified form required. A table
//                                may have several (they coexist). `uq` (only one) / `uq1`,`uq2`..
//                                (two or more, declaration order) is shown alongside in type
//                                labels)
//
// Undeclared reference targets / unknown types / duplicate declarations are all validation
// errors (= not publishable) (picked up by dialect.ts).
//
// Band order (SoT for layoutSchemaGraph): column bands are built from the depth (= level) of
// inter-group edges (edges closed within a group are excluded). Groups that reference no other
// group (including groups that are only referenced) are level 0; a referencing group is one
// level deeper (= the band to the right) than the group it references. Bands run left → right
// in ascending level; groups of the same level stack top → bottom in declaration order (a band
// may hold several groups).

import { compute, EngineError } from "./compute.js";
import { hashId, round1, textW } from "./graph-common.js";
import { scanSchemaComments } from "./schema-comments.js";

/** Closed set of scalar types (anything else is a validation error). */
export const SCHEMA_SCALAR_TYPES = ["string", "number", "bool", "json", "timestamp"] as const;
export type SchemaScalarType = (typeof SCHEMA_SCALAR_TYPES)[number];

/** A single field. kind = pk / fk / fkList (fk[]) / scalar. */
export interface SchemaField {
    name: string;
    kind: "pk" | "fk" | "fkList" | "scalar";
    /**
     * Scalar only. `kind: "scalar"` has two origins: a plain scalar = one of the closed set
     * `SCHEMA_SCALAR_TYPES`; from `enum("a"|"b")` = the display label itself, the written values
     * joined with `|` (e.g. `"a"|"b"`).
     */
    type?: string;
    /** fk / fkList only. A union (`fk(a|b)`) yields several. */
    targets?: string[];
}

export interface SchemaTable {
    name: string;
    fields: SchemaField[];
    /** Lines without a value (= descriptions). */
    notes: string[];
    /**
     * Field names in the composite primary key (`pk(<field>, <field>, ...)`), in declaration
     * order. A single pk stays as `kind: "pk"` on the field (it can't coexist with this array =
     * validation error). Absent = no composite pk. The fields' own `kind` is unchanged (an fk
     * stays an fk = edges are unaffected).
     */
    pk?: string[];
    /**
     * Field names of each unique constraint (`unique(<field>, ...)`), in declaration order. One
     * element per constraint; a table may declare several uniques (= array of arrays;
     * `unique(a)` alongside `unique(b, c)` is valid). A unique over the same column set as the pk
     * is rejected as a validation error (the pk is already unique), so only column sets that
     * differ from the pk end up here. The fields' own `kind` is unchanged (= no extra edges).
     */
    unique?: string[][];
}

/** A group delimited by `###`. A frame + heading is drawn on the graph only when it has a label. */
export interface SchemaGroup {
    label?: string;
    /** Member table names (declaration order). groups partition all tables (none is ungrouped). */
    tables: string[];
}

/** One fk reference = one edge (a union yields one per target). */
export interface SchemaEdge {
    from: string;
    /** Field index within the from table (key for hover linkage). */
    fieldIndex: number;
    field: string;
    to: string;
    /** Whether it's fk[] (1:N). */
    list: boolean;
}

export interface SchemaModel {
    groups: SchemaGroup[];
    tables: SchemaTable[];
    edges: SchemaEdge[];
}

/** Error with a DSL line number (0-indexed, relative to the DSL). */
export interface SchemaParseError {
    line: number;
    message: string;
}

export interface SchemaParseResult {
    model: SchemaModel;
    errors: SchemaParseError[];
}

/**
 * table DSL → graph model + errors. Even with errors, a partial model is returned
 * (so preview can show "validation errors + as much as can be drawn" at the same time).
 */
export const parseSchemaSource = (source: string): SchemaParseResult => {
    const scanned = scanSchemaComments(source);
    const [result] = compute<SchemaParseResult[]>("schema", [scanned.source]);
    if (!result?.model || !Array.isArray(result.errors))
        throw new EngineError("response", "Invalid schema");
    return { model: result.model, errors: [...scanned.errors, ...result.errors] };
};

/**
 * Short id derived deterministically from the model contents. Used as the namespace for SVG
 * markers / classes (no id collisions when one page has several graphs; no randomness / time =
 * reproducible builds).
 */
export const schemaGraphUid = (model: SchemaModel): string => hashId(JSON.stringify(model));

/* ---------------------------------------------------------------- layout ---- */

/**
 * One row in a table box (field or note). All coordinates are absolute px (= the renderer holds
 * no geometry). y = row center, baseline = text baseline, x = left edge of the name,
 * typeX = right edge of the type label.
 */
export interface SchemaLayoutRow {
    kind: SchemaField["kind"] | "note";
    name: string;
    /** Type label (`pk` / `fk` / `fk[]` / scalar type name; empty for notes). */
    type: string;
    y: number;
    baseline: number;
    x: number;
    typeX: number;
    /** Field rows only (undefined for notes). Key for hover linkage. */
    fieldIndex?: number;
}

export interface SchemaLayoutTable {
    name: string;
    index: number;
    x: number;
    y: number;
    w: number;
    h: number;
    headerH: number;
    /** Text baseline y of the header (table name). */
    headerBaseline: number;
    /** Corner radius of the box. */
    radius: number;
    rows: SchemaLayoutRow[];
}

export interface SchemaLayoutGroup {
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    /**
     * Member table names (declaration order). Column reordering (independent groups pushed left)
     * makes the order of `layout.groups` diverge from the declaration order of `model.groups`, so
     * this lets the mapping be looked up without relying on index matching (used by
     * `schemaGraphClientData`).
     */
    members: string[];
}

/**
 * Minimal box shape read by edge routing (`SchemaLayoutTable` satisfies it structurally). The
 * client passes data of this shape, embedded in the SVG, to the same `routeSchemaEdges` (= the
 * routing rules aren't implemented twice).
 */
export interface SchemaRouteBox {
    name: string;
    index: number;
    x: number;
    y: number;
    w: number;
    h: number;
    headerH: number;
    /** Used to look up fk rows' y (no fieldIndex = note row). */
    rows: readonly { y: number; fieldIndex?: number }[];
}

/** One interactive-UI (React Flow) node = a table box, with the static SVG's position / content. */
export interface SchemaFlowNode {
    name: string;
    index: number;
    x: number;
    y: number;
    w: number;
    h: number;
    headerH: number;
    /** Rows (field / note). dy = center y from the box top (vertical position of the handle). */
    rows: {
        kind: SchemaField["kind"] | "note";
        label: string;
        type: string;
        dy: number;
        fieldIndex?: number;
    }[];
}

/**
 * Client data embedded in the SVG (`data-sg-layout`). The interactive UI (React Flow) reads only
 * this and starts from the same picture as the static SVG (= no parse or layout on the client).
 */
export interface SchemaGraphClientData {
    uid: string;
    width: number;
    height: number;
    nodes: SchemaFlowNode[];
    edges: SchemaEdge[];
    /** Group frames (labeled only). members = member table names (to refit frames after drag). */
    groups: { label: string; x: number; y: number; w: number; h: number; members: string[] }[];
    /**
     * Source text of the table DSL as written (the `schemath` body itself). The interactive UI's
     * source reader shows it as-is. Not derived from the model, since rebuilding it from the model
     * would lose notes / blank lines / ordering. When absent, the reader button isn't shown.
     */
    source?: string;
}

/** One interactive-UI edge, with its exit and entry sides decided (independent of the UI lib). */
export interface SchemaFlowEdge {
    id: string;
    from: string;
    to: string;
    fieldIndex: number;
    list: boolean;
    /** Exit side / entry side (l = left, r = right). Recomputed when a box moves. */
    sourceSide: "l" | "r";
    targetSide: "l" | "r";
}

/**
 * Decides each edge's connecting sides from the current box positions (a pure function meant to
 * be re-called on every drag). Target to the right: exit right, enter left; to the left: the
 * reverse; overlapping: rightward.
 */
export const schemaFlowEdges = (
    nodes: readonly { name: string; x: number; w: number }[],
    edges: readonly SchemaEdge[],
): SchemaFlowEdge[] => {
    const byName = new Map(nodes.map((n) => [n.name, n]));
    return edges.map((e) => {
        const s = byName.get(e.from);
        const t = byName.get(e.to);
        const rightward = s != null && t != null && t.x + t.w / 2 >= s.x + s.w / 2;
        return {
            id: `${e.from}.${e.field}-${e.fieldIndex}→${e.to}`,
            from: e.from,
            to: e.to,
            fieldIndex: e.fieldIndex,
            list: e.list,
            sourceSide: rightward ? "r" : "l",
            targetSide: rightward ? "l" : "r",
        };
    });
};

export interface SchemaLayoutEdge {
    /** Table index (index into SchemaLayout.tables). */
    from: number;
    to: number;
    fieldIndex: number;
    list: boolean;
    /** SVG path d: orthogonal, 3 segments up close, 5 below the tables between distant columns. */
    d: string;
}

export interface SchemaLayout {
    width: number;
    height: number;
    groups: SchemaLayoutGroup[];
    tables: SchemaLayoutTable[];
    edges: SchemaLayoutEdge[];
    /** Baseline y of the legend (only when fk[] exists). */
    legendY?: number;
}

// Geometry constants (px). Font metrics can't be measured, so widths are charWidth estimates
// (= deterministic).
const M = {
    headerH: 26,
    rowH: 19,
    padX: 11,
    padBottom: 9,
    gapNameType: 18,
    minW: 158,
    gapY: 22,
    gapInnerX: 30,
    gapGroupX: 108,
    /** Gap between groups stacked in one band (frame bottom → top of next group's label area). */
    gapGroupY: 40,
    framePad: 14,
    frameLabelH: 22,
    maxColH: 1020,
    lane: 10,
    corner: 7,
    margin: 16,
    legendH: 24,
    radius: 10,
    /** How far the text baseline sits below the row center (assumes a ~11.5px font). */
    baselineDrop: 4,
} as const;

/** Left edge of the legend / group labels (used by the renderer). */
export const SCHEMA_LAYOUT_MARGIN = M.margin;
/** Minimum gap between groups stacked in one band (tests use it to verify non-overlap). */
export const SCHEMA_GAP_GROUP_Y = M.gapGroupY;
/** Group frame label-area height / padding (tests use them to derive the "label top"). */
export const SCHEMA_FRAME_LABEL_H = M.frameLabelH;
export const SCHEMA_FRAME_PAD = M.framePad;

// compositePk = whether this field takes part in the table's composite pk (`pk(...)`).
// uniqueLabel = label of the unique constraint it takes part in ("uq", or "uq1"/"uq2".. in
// declaration order; undefined if none). The combined order is `pk uq <type>` (e.g. `pk fk` /
// `uq1 fk` / `pk uq fk[]` / `uq string`). A single pk (`kind: "pk"`) has no "type" slot (base is
// undefined), so only isPk (from kind or from compositePk) goes first and "pk" isn't listed
// twice. A single pk and a composite pk never coexist (error at parse time), so a field with
// compositePk true never has kind "pk". Handling it all here means both the static SVG (html.ts)
// and React Flow (schemaGraphClientData) pick it up automatically, with no extra render branches.
const typeLabel = (f: SchemaField, compositePk = false, uniqueLabel?: string): string => {
    const isPk = f.kind === "pk" || compositePk;
    const base =
        f.kind === "pk"
            ? undefined
            : f.kind === "fk"
              ? "fk"
              : f.kind === "fkList"
                ? "fk[]"
                : (f.type ?? "");
    return [
        ...(isPk ? ["pk"] : []),
        ...(uniqueLabel == null ? [] : [uniqueLabel]),
        ...(base == null ? [] : [base]),
    ].join(" ");
};

// Builds a reverse lookup from table.unique: field name → uq label ("uq", or "uq1"/"uq2".. in
// declaration order). A table with a single unique gets no number (every column belongs to the
// same one constraint, so it's unnecessary); with two or more, declaration-order numbers show
// which columns share a constraint. If a field takes part in several constraints (rare), the
// label of the first one found (= earliest in declaration order) wins.
const uniqueLabelsOf = (table: SchemaTable): Map<string, string> => {
    const constraints = table.unique ?? [];
    const labels = new Map<string, string>();
    constraints.forEach((fields, i) => {
        const label = constraints.length > 1 ? `uq${i + 1}` : "uq";
        for (const f of fields) {
            if (!labels.has(f)) {
                labels.set(f, label);
            }
        }
    });
    return labels;
};

/** Row from the measure stage (y relative to the table top; layout assigns absolute coords). */
interface MeasuredRow {
    kind: SchemaLayoutRow["kind"];
    name: string;
    type: string;
    y: number;
    fieldIndex?: number;
}

interface Measured {
    w: number;
    h: number;
    rows: MeasuredRow[];
}

// Box size + rows (y relative to the table top). Width fits the longest "name + type label" row.
const measure = (table: SchemaTable): Measured => {
    const rows: MeasuredRow[] = [];
    let y = M.headerH;
    let inner = textW(table.name, 12.5 / 12);
    const pkFields = new Set(table.pk ?? []);
    const uqLabels = uniqueLabelsOf(table);
    table.fields.forEach((f, fieldIndex) => {
        const type = typeLabel(f, pkFields.has(f.name), uqLabels.get(f.name));
        inner = Math.max(inner, textW(f.name) + M.gapNameType + textW(type, 10.5 / 12));
        rows.push({ kind: f.kind, name: f.name, type, y: y + M.rowH / 2, fieldIndex });
        y += M.rowH;
    });
    for (const note of table.notes) {
        inner = Math.max(inner, textW(note, 10.5 / 12));
        rows.push({ kind: "note", name: note, type: "", y: y + M.rowH / 2 });
        y += M.rowH;
    }
    return {
        w: Math.max(M.minW, Math.ceil(inner + M.padX * 2)),
        h: y + M.padBottom,
        rows,
    };
};

interface Placement {
    tables: [index: number, x: number, y: number][];
    frames: [group: number, x: number, y: number, w: number, h: number][];
    bottom: number;
}

// Keep measured text and table identity on the rendering side of the boundary.
function placeTables(
    model: SchemaModel,
    measured: Measured[],
    indexOf: Map<string, number>,
    refsOf: Set<number>[],
): Placement {
    const groups = model.groups.map((group) => ({
        tables: group.tables.map((name) => indexOf.get(name)).filter((i): i is number => i != null),
        labeled: !!group.label,
    }));
    if (!groups.length) return { tables: [], frames: [], bottom: M.margin };
    const [plan] = compute<Placement[]>(
        "placement",
        {
            sizes: measured.map(({ w, h }) => [w, h]),
            groups: groups.map((group, i) => ({ ...group, deps: [...(refsOf[i] ?? [])] })),
            settings: M,
        },
        undefined,
        ([item]) => {
            const valid = (row: number[], size: number, limit: number) =>
                row.length === size &&
                row.every(Number.isFinite) &&
                Number.isInteger(row[0]) &&
                (row[0] as number) >= 0 &&
                (row[0] as number) < limit;
            if (
                !item ||
                !Number.isFinite(item.bottom) ||
                !item.tables.every((r) => valid(r, 3, measured.length)) ||
                !item.frames.every((r) => valid(r, 5, groups.length))
            )
                throw new EngineError("response", "Invalid table placement");
        },
    );
    if (!plan) throw new EngineError("response", "Missing placement");
    return plan;
}

interface RoutedSchemaEdges {
    edges: SchemaLayoutEdge[];
    /** Bottom of the drawn area including edges. Feeds the layout height and legend position. */
    bottom: number;
}

/** Measure the tables here, then let Rust place the groups and route the edges. */
export const layoutSchemaGraph = (model: SchemaModel): SchemaLayout => {
    const measured = model.tables.map(measure);
    const indexOf = new Map(model.tables.map((t, i) => [t.name, i]));

    const groupOfTable = new Map<string, number>();
    model.groups.forEach((g, gi) => {
        for (const name of g.tables) {
            groupOfTable.set(name, gi);
        }
    });

    // Set of groups referenced by group gi (edges closed within a group are excluded).
    const refsOf: Set<number>[] = model.groups.map(() => new Set<number>());
    for (const edge of model.edges) {
        const gf = groupOfTable.get(edge.from);
        const gt = groupOfTable.get(edge.to);
        if (gf == null || gt == null || gf === gt) {
            continue;
        }
        refsOf[gf]?.add(gt);
    }

    const { tables: positions, frames, bottom } = placeTables(model, measured, indexOf, refsOf);
    const tables: SchemaLayoutTable[] = positions.map(([index, x, y]) => {
        const table = model.tables[index] as SchemaTable;
        const size = measured[index] as Measured;
        return {
            name: table.name,
            index,
            x,
            y,
            w: size.w,
            h: size.h,
            headerH: M.headerH,
            headerBaseline: y + M.headerH / 2 + M.baselineDrop,
            radius: M.radius,
            rows: size.rows.map((row) => ({
                ...row,
                y: row.y + y,
                baseline: row.y + y + M.baselineDrop,
                x: x + M.padX,
                typeX: x + size.w - M.padX,
            })),
        };
    });
    const groups: SchemaLayoutGroup[] = frames.map(([index, x, y, w, h]) => {
        const group = model.groups[index] as SchemaGroup;
        return { label: group.label ?? "", x, y, w, h, members: group.tables };
    });

    const routed = routeSchemaEdgesWithExtent(tables, model.edges);
    const edges = routed.edges;

    const hasList = model.edges.some((e) => e.list);
    const width = Math.max(
        M.minW + M.margin * 2,
        Math.ceil(tables.reduce((w, t) => Math.max(w, t.x + t.w), 0) + M.margin),
    );
    const contentBottom = Math.max(bottom, routed.bottom);
    const legendY = hasList ? contentBottom + M.legendH - 8 : undefined;
    const height = Math.ceil(contentBottom + M.margin + (hasList ? M.legendH : 0));

    return {
        width,
        height,
        groups,
        tables,
        edges,
        ...(legendY == null ? {} : { legendY }),
    };
};

/**
 * Boxes + references → edge routes. A pure function so that layout (at build time) and the
 * client (recomputing after a box drag) share the same routing rules (= one SoT for drawing).
 * Bundling: edges that "enter the same target from the same column" share a trunk (vertical
 * line) in the gutter next to that column and an entry point, merging into short exit stubs +
 * one trunk + one crossing (the number of lines is target × column, not the reference count).
 */
const routeSchemaEdgesWithExtent = (
    boxes: readonly SchemaRouteBox[],
    edges: readonly SchemaEdge[],
): RoutedSchemaEdges => {
    if (!edges.length)
        return { edges: [], bottom: boxes.reduce((max, box) => Math.max(max, box.y + box.h), 0) };
    const indexOf = new Map(boxes.map((t) => [t.name, t.index]));
    const byIndex = new Map(boxes.map((t) => [t.index, t]));
    // Model indices may be sparse after a drag or deletion. The numeric
    // request uses the current box order and carries no labels.
    const positions = new Map(boxes.map((box, i) => [box.index, i]));
    const valid = edges.flatMap((edge) => {
        const from = indexOf.get(edge.from),
            to = indexOf.get(edge.to);
        if (from === undefined || to === undefined) return [];
        const source = byIndex.get(from) as SchemaRouteBox;
        const row = source.rows.find((r) => r.fieldIndex === edge.fieldIndex);
        const y = row?.y ?? source.y + source.headerH / 2;
        return [{ from, to, y, fieldIndex: edge.fieldIndex, list: edge.list }];
    });
    const [result] = compute<{ paths: string[]; bottom: number }[]>(
        "schemaRoutes",
        {
            ...M,
            boxes: boxes.map(({ x, y, w, h, headerH }) => [x, y, w, h, headerH]),
            edges: valid.map(({ from, to, y }) => [positions.get(from), positions.get(to), y]),
        },
        undefined,
        ([route]) => {
            if (
                !route ||
                !Number.isFinite(route.bottom) ||
                route.paths.length !== valid.length ||
                !route.paths.every((d) => typeof d === "string")
            )
                throw new EngineError("response", "Invalid schema routes");
        },
    );
    if (!result) throw new EngineError("response", "Missing schema routes");
    return {
        edges: valid.map(({ from, to, fieldIndex, list }, i) => ({
            from,
            to,
            fieldIndex,
            list,
            d: result.paths[i] as string,
        })),
        bottom: result.bottom,
    };
};

export const routeSchemaEdges = (
    boxes: readonly SchemaRouteBox[],
    edges: readonly SchemaEdge[],
): SchemaLayoutEdge[] => routeSchemaEdgesWithExtent(boxes, edges).edges;

/** layout → interactive-UI data (payload embedded in the static SVG; same positions / content). */
export const schemaGraphClientData = (
    uid: string,
    model: SchemaModel,
    layout: SchemaLayout,
    source?: string,
): SchemaGraphClientData => ({
    uid,
    width: layout.width,
    height: layout.height,
    nodes: layout.tables.map((t) => ({
        name: t.name,
        index: t.index,
        x: t.x,
        y: t.y,
        w: t.w,
        h: t.h,
        headerH: t.headerH,
        rows: t.rows.map((r) => ({
            kind: r.kind,
            label: r.name,
            type: r.type,
            dy: round1(r.y - t.y),
            ...(r.fieldIndex == null ? {} : { fieldIndex: r.fieldIndex }),
        })),
    })),
    edges: model.edges,
    groups: layout.groups.map((g) => ({
        label: g.label,
        x: g.x,
        y: g.y,
        w: g.w,
        h: g.h,
        members: g.members,
    })),
    ...(source == null || source === "" ? {} : { source }),
});
