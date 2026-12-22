//! Numeric edge geometry shared by graphth and schemath. Labels, DOM nodes
//! and Dagre objects stay in their renderer.
use crate::Result;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt::Write;

// ECMAScript rounds halfway cases toward positive infinity.
fn nearest(x: f64) -> f64 {
    let floor = x.floor();
    if x - floor < 0.5 { floor } else { floor + 1.0 }
}

fn round(x: f64) -> f64 {
    nearest(x * 10.0) / 10.0
}

fn point(x: f64, y: f64) -> String {
    format!("{},{}", round(x), round(y))
}

fn orthogonal(sx: f64, sy: f64, cx: f64, ty: f64, tx: f64, corner: f64) -> String {
    let start = point(sx, sy);
    let end = point(tx, ty);
    if (sy - ty).abs() < 0.6 {
        return format!("M{start} L{end}");
    }
    let half = (ty - sy).abs() / 2.0;
    let a = corner.min((cx - sx).abs()).min(half);
    let b = corner.min((tx - cx).abs()).min(half);
    let vertical = if ty > sy { 1.0 } else { -1.0 };
    format!(
        "M{start} L{} Q{} {} L{} Q{} {} L{end}",
        point(cx - a.copysign(cx - sx), sy),
        point(cx, sy),
        point(cx, sy + vertical * a),
        point(cx, ty - vertical * b),
        point(cx, ty),
        point(cx + b.copysign(tx - cx), ty)
    )
}

fn detour(points: [(f64, f64); 6], corner: f64) -> String {
    let mut path = format!("M{}", point(points[0].0, points[0].1));
    for triple in points.windows(3) {
        let (x, y) = triple[1];
        let (dx, dy) = (x - triple[0].0, y - triple[0].1);
        let (ex, ey) = (triple[2].0 - x, triple[2].1 - y);
        let radius = corner
            .min((dx.abs() + dy.abs()) / 2.0)
            .min((ex.abs() + ey.abs()) / 2.0);
        let shift = |delta: f64| {
            if delta == 0.0 {
                0.0
            } else {
                radius.copysign(delta)
            }
        };
        write!(
            path,
            " L{} Q{} {}",
            point(x - shift(dx), y - shift(dy)),
            point(x, y),
            point(x + shift(ex), y + shift(ey))
        )
        .unwrap();
    }
    write!(path, " L{}", point(points[5].0, points[5].1)).unwrap();
    path
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Graph {
    boxes: Vec<[f64; 4]>,
    edges: Vec<[usize; 2]>,
    corner: f64,
    vertical_eps: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Path {
    d: String,
    label_x: f64,
    label_y: f64,
    label_anchor: &'static str,
}

fn center_x(b: [f64; 4]) -> f64 {
    b[0] + b[2] / 2.0
}
fn center_y(b: [f64; 4]) -> f64 {
    b[1] + b[3] / 2.0
}

pub(crate) fn graph(input: Graph) -> Result<Vec<Path>> {
    let Graph {
        boxes,
        edges,
        corner,
        vertical_eps,
    } = input;
    if boxes.len() > 100_000 || edges.len() > 100_000 {
        return Err("limit");
    }
    let mut slots = HashMap::<(usize, bool, bool), Vec<(usize, f64)>>::new();
    let mut heights = vec![[0.0; 2]; edges.len()];
    for (i, &[from, to]) in edges.iter().enumerate() {
        let source = *boxes.get(from).ok_or("invalid")?;
        let target = *boxes.get(to).ok_or("invalid")?;
        let delta = center_x(target) - center_x(source);
        if delta.abs() < vertical_eps {
            continue;
        }
        slots
            .entry((from, true, delta >= 0.0))
            .or_default()
            .push((i, center_y(target)));
        slots
            .entry((to, false, delta >= 0.0))
            .or_default()
            .push((i, center_y(source)));
    }
    for ((index, source, _), mut group) in slots {
        let [_, y, _, height] = boxes[index];
        group.sort_by(|a, b| a.1.total_cmp(&b.1));
        let count = (group.len() + 1) as f64;
        for (i, (edge, _)) in group.into_iter().enumerate() {
            heights[edge][usize::from(!source)] = y + height * (i + 1) as f64 / count;
        }
    }
    Ok(edges
        .into_iter()
        .zip(heights)
        .map(|([from, to], [sy, ty])| {
            let (s, t) = (boxes[from], boxes[to]);
            let dx = center_x(t) - center_x(s);
            if dx.abs() < vertical_eps {
                let down = center_y(t) >= center_y(s);
                let x = round(center_x(s).min(center_x(t)));
                let a = if down { s[1] + s[3] } else { s[1] };
                let b = if down { t[1] } else { t[1] + t[3] };
                Path {
                    d: format!("M{} L{}", point(x, a), point(x, b)),
                    label_x: round(x + 6.0),
                    label_y: round((a + b) / 2.0),
                    label_anchor: "start",
                }
            } else {
                let sx = if dx >= 0.0 { s[0] + s[2] } else { s[0] };
                let tx = if dx >= 0.0 { t[0] } else { t[0] + t[2] };
                let cx = (sx + tx) / 2.0;
                let straight = (sy - ty).abs() < 0.6;
                Path {
                    d: orthogonal(sx, sy, cx, ty, tx, corner),
                    label_x: round(if straight { cx } else { cx + 6.0 }),
                    label_y: round(if straight { sy - 7.0 } else { (sy + ty) / 2.0 }),
                    label_anchor: if straight { "middle" } else { "start" },
                }
            }
        })
        .collect())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Schema {
    // x, y, width, height, header height
    boxes: Vec<[f64; 5]>,
    // Source and target positions in boxes, followed by the source row y.
    edges: Vec<(usize, usize, f64)>,
    corner: f64,
    gap_inner_x: f64,
    lane: f64,
    gap_y: f64,
    header_h: f64,
}

struct Column {
    x: f64,
    right: f64,
}

struct Bundle {
    target: usize,
    trunk: f64,
    room: f64,
    entry: f64,
    lane_y: Option<f64>,
}

struct Edge {
    start: (f64, f64),
    target_x: f64,
    target_trunk: f64,
    bundle: usize,
}

#[derive(Serialize)]
pub(crate) struct Routes {
    paths: Vec<String>,
    bottom: f64,
}

pub(crate) fn schema(input: Schema) -> Result<[Routes; 1]> {
    let Schema {
        boxes,
        edges,
        corner,
        gap_inner_x,
        lane,
        gap_y,
        header_h,
    } = input;
    if boxes.len() > 100_000 || edges.len() > 100_000 {
        return Err("limit");
    }
    let mut order: Vec<_> = (0..boxes.len()).collect();
    order.sort_by(|&i, &j| boxes[i][0].total_cmp(&boxes[j][0]));
    let mut columns: Vec<Column> = Vec::new();
    let mut indices = vec![0; boxes.len()];
    let mut table_bottom: f64 = 0.0;
    for index in order {
        let [x, y, w, h, _] = boxes[index];
        if columns.last().is_none_or(|col| col.x != x) {
            columns.push(Column { x, right: 0.0 });
        }
        indices[index] = columns.len() - 1;
        let col = columns.last_mut().unwrap();
        col.right = col.right.max(x + w);
        table_bottom = table_bottom.max(y + h);
    }
    let gutter = |index: usize, right: bool| {
        let col = &columns[index];
        if right {
            (
                col.right,
                columns
                    .get(index + 1)
                    .map_or(col.right + gap_inner_x, |n| n.x),
            )
        } else {
            (
                if index == 0 {
                    col.x - gap_inner_x
                } else {
                    columns[index - 1].right
                },
                col.x,
            )
        }
    };

    // Maintain first occurrence order. Each (target, side, source column)
    // bundle gets its own trunk and a single long-distance lane if needed.
    let mut ids = HashMap::new();
    let mut bundles = Vec::new();
    let mut trunks = HashMap::<i64, Vec<usize>>::new();
    let mut sides = HashMap::<(usize, bool), Vec<usize>>::new();
    let mut routes = Vec::with_capacity(edges.len());
    let mut bottom = table_bottom;
    let mut long_count = 0;
    for (from, to, sy) in edges {
        let &[sx, _, sw, _, _] = boxes.get(from).ok_or("invalid")?;
        let &[tx, ty, tw, _, th] = boxes.get(to).ok_or("invalid")?;
        let forward = tx >= sx + sw;
        let exit_right = forward || tx + tw > sx;
        let a = indices[from];
        let b = indices[to];
        let bundle = *ids.entry((to, forward, a)).or_insert_with(|| {
            let (left, right) = gutter(a, exit_right);
            let trunk = (left + right) / 2.0;
            let lane_y = if a.abs_diff(b) > 1 {
                bottom = table_bottom + gap_y + long_count as f64 * lane;
                long_count += 1;
                Some(bottom)
            } else {
                None
            };
            let index = bundles.len();
            bundles.push(Bundle {
                target: to,
                trunk,
                room: ((right - left) / 2.0 - 6.0).clamp(0.0, 12.0),
                entry: ty + th / 2.0,
                lane_y,
            });
            trunks.entry(nearest(trunk) as i64).or_default().push(index);
            sides.entry((to, forward)).or_default().push(index);
            index
        });
        let (left, right) = gutter(b, !forward);
        routes.push(Edge {
            start: (if exit_right { sx + sw } else { sx }, sy),
            target_x: if forward { tx } else { tx + tw },
            target_trunk: (left + right) / 2.0,
            bundle,
        });
    }
    for group in trunks.into_values().filter(|g| g.len() > 1) {
        let gaps = (group.len() - 1) as f64;
        for (i, id) in group.into_iter().enumerate() {
            let b = &mut bundles[id];
            let step = lane.min(2.0 * b.room / gaps);
            b.trunk += (i as f64 - gaps / 2.0) * step;
        }
    }
    for group in sides.into_values() {
        let count = group.len() as f64;
        for (i, id) in group.into_iter().enumerate() {
            let b = &mut bundles[id];
            let step = ((boxes[b.target][3] - header_h) / count).min(6.0);
            b.entry += (i as f64 - (count - 1.0) / 2.0) * step;
        }
    }
    let paths = routes
        .into_iter()
        .map(|r| {
            let bundle = &bundles[r.bundle];
            let (sx, sy) = r.start;
            let (tx, ty) = (r.target_x, bundle.entry);
            match bundle.lane_y {
                Some(y) => detour(
                    [
                        r.start,
                        (bundle.trunk, sy),
                        (bundle.trunk, y),
                        (r.target_trunk, y),
                        (r.target_trunk, ty),
                        (tx, ty),
                    ],
                    corner,
                ),
                None => orthogonal(sx, sy, bundle.trunk, ty, tx, corner),
            }
        })
        .collect();
    Ok([Routes { paths, bottom }])
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rounding_and_short_segments_match_the_svg_renderer() {
        assert_eq!(point(1.25, -1.25), "1.3,-1.2");
        assert_eq!(point(-0.01, 0.04), "0,0");
        assert_eq!(orthogonal(1.0, 2.0, 3.0, 2.55, 4.0, 7.0), "M1,2 L4,2.6");
        assert_eq!(
            orthogonal(1.0, 1.0, 2.0, 3.0, 3.0, 7.0),
            "M1,1 L1,1 Q2,1 2,2 L2,2 Q2,3 3,3 L3,3"
        );
    }
}
