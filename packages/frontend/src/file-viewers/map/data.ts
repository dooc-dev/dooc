import { gpx } from "@tmcw/togeojson";
import { unzipSync } from "fflate";
import { applyVisibility, type KmlNode, kmlContent } from "./kml.js";

export interface Position {
    lon: number;
    lat: number;
    elevation?: number;
}

export interface Shape {
    kind: "Point" | "LineString" | "Polygon";
    paths: Position[][];
}

export interface MapFeature {
    name: string;
    properties: Record<string, unknown>;
    shapes: Shape[];
    hidden?: boolean;
}

export interface MapData {
    features: MapFeature[];
    tree?: KmlNode[];
}

const maxBytes = 16 * 1024 * 1024;
const maxFeatures = 20_000;
const maxPoints = 300_000;

function record(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function array(value: unknown): unknown[] {
    if (!Array.isArray(value)) throw new Error("Expected an array of map data.");
    return value;
}

// Keep separate paths for holes, disconnected track segments and MultiPolygon parts.
export function mapFeatures(data: unknown, leaves?: KmlNode[]): MapFeature[] {
    let points = 0;
    function position(value: unknown): Position {
        if (++points > maxPoints) throw new Error("The map exceeds 300,000 positions.");
        const [lon, lat, elevation] = array(value);
        if (
            typeof lon !== "number" ||
            !Number.isFinite(lon) ||
            Math.abs(lon) > 180 ||
            typeof lat !== "number" ||
            !Number.isFinite(lat) ||
            Math.abs(lat) > 90
        )
            throw new Error("Expected longitude and latitude in degrees.");
        return {
            lon,
            lat,
            elevation:
                typeof elevation === "number" && Number.isFinite(elevation) ? elevation : undefined,
        };
    }
    function line(value: unknown): Position[] {
        const coordinates = array(value);
        if (coordinates.length < 2) throw new Error("A line needs at least two positions.");
        return coordinates.map(position);
    }
    function polygon(value: unknown): Shape {
        const paths = array(value).map(line);
        if (!paths.length || paths.some((path) => path.length < 3))
            throw new Error("Invalid map polygon.");
        return { kind: "Polygon", paths };
    }
    function shapes(value: unknown, depth = 0): Shape[] {
        if (value === null) return [];
        if (!record(value) || depth > 16) throw new Error("Invalid map geometry.");
        const coords = value.coordinates;
        switch (value.type) {
            case "GeometryCollection":
                return array(value.geometries).flatMap((item) => shapes(item, depth + 1));
            case "Point":
                return [{ kind: "Point", paths: [[position(coords)]] }];
            case "MultiPoint":
                return [{ kind: "Point", paths: [array(coords).map(position)] }];
            case "LineString":
                return [{ kind: "LineString", paths: [line(coords)] }];
            case "MultiLineString":
                return [{ kind: "LineString", paths: array(coords).map(line) }];
            case "Polygon":
                return [polygon(coords)];
            case "MultiPolygon":
                return array(coords).map(polygon);
            default:
                throw new Error("Unsupported map geometry.");
        }
    }

    const items = record(data) && data.type === "FeatureCollection" ? array(data.features) : [data];
    if (items.length > maxFeatures) throw new Error("The map exceeds 20,000 features.");
    const features: MapFeature[] = [];
    for (const [index, item] of items.entries()) {
        if (!record(item)) throw new Error("Invalid map feature.");
        const geometry = shapes(item.type === "Feature" ? item.geometry : item);
        const visible = geometry.filter((shape) => shape.paths[0]?.length);
        const first = visible[0];
        if (!first) continue;
        const properties = record(item.properties) ? item.properties : {};
        const label = [properties.name, properties.title, properties.label, item.id].find(
            (value) => (typeof value === "string" && value.trim()) || typeof value === "number",
        );
        const name =
            label === undefined
                ? `${first.kind} ${features.length + 1}`
                : String(label).slice(0, 200);
        const node = leaves?.[index];
        if (node) node.index = features.length;
        features.push({ name: node?.name ?? name, properties, shapes: visible });
    }
    if (!features.length) throw new Error("This file has no visible map features.");
    return features;
}

// KMZ may include icons, images and linked documents. Only inflate KML data.
export function readKmz(bytes: Uint8Array): string {
    let total = 0;
    const files = unzipSync(bytes, {
        filter(entry) {
            if (!/\.kml$/i.test(entry.name) || entry.name.startsWith("__MACOSX/")) return false;
            total += Math.max(entry.originalSize, entry.size);
            if (total > maxBytes) throw new Error("The unpacked KML exceeds 16 MB.");
            return true;
        },
    });
    const paths = Object.keys(files);
    const main = paths.find((path) => /^doc\.kml$/i.test(path)) ?? paths[0];
    if (!main) throw new Error("The archive has no KML document.");
    return new TextDecoder().decode(files[main]);
}

export async function readMapData(file: File): Promise<MapData> {
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (file.size > maxBytes) throw new Error("The map exceeds 16 MB.");
    const text =
        ext === "kmz" ? readKmz(new Uint8Array(await file.arrayBuffer())) : await file.text();
    if (ext === "gpx" || ext === "kml" || ext === "kmz") {
        if (/<!DOCTYPE|<\?xml-stylesheet/i.test(text))
            throw new Error("Unsupported map XML declaration.");
        const xml = new DOMParser().parseFromString(text, "application/xml");
        const expected = ext === "gpx" ? "gpx" : "kml";
        if (xml.documentElement.localName !== expected || xml.querySelector("parsererror"))
            throw new Error(`Invalid ${expected.toUpperCase()} document.`);
        if (expected === "gpx") return { features: mapFeatures(gpx(xml)) };
        const { data, leaves, tree } = kmlContent(xml);
        const features = mapFeatures(data, leaves);
        applyVisibility(tree, features);
        return { tree, features };
    }
    return { features: mapFeatures(JSON.parse(text)) };
}

export async function readMap(file: File) {
    return (await readMapData(file)).features;
}
