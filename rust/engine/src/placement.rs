//! Numeric schema placement. The caller measures text and owns the table models.
use crate::Result;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    gap_y: f64,
    gap_inner_x: f64,
    gap_group_x: f64,
    gap_group_y: f64,
    frame_label_h: f64,
    frame_pad: f64,
    max_col_h: f64,
    margin: f64,
}

#[derive(Deserialize)]
struct Group {
    tables: Vec<usize>,
    deps: Vec<usize>,
    labeled: bool,
}

#[derive(Deserialize)]
pub(crate) struct Diagram {
    sizes: Vec<[f64; 2]>,
    groups: Vec<Group>,
    settings: Settings,
}

#[derive(Serialize)]
pub(crate) struct Placement {
    tables: Vec<(usize, f64, f64)>,
    frames: Vec<(usize, f64, f64, f64, f64)>,
    bottom: f64,
}

// Match declaration-order DFS, ignoring only edges back to the current
// ancestors. A long reference chain never grows the native or Wasm stack.
fn levels(groups: &[Group]) -> Result<Vec<usize>> {
    let mut done = vec![false; groups.len()];
    let mut active = vec![false; groups.len()];
    let mut levels = vec![0; groups.len()];
    let mut stack = Vec::new();
    for root in 0..groups.len() {
        if done[root] {
            continue;
        }
        active[root] = true;
        stack.push((root, 0));
        while let Some(&(i, next)) = stack.last() {
            let Some(&dep) = groups[i].deps.get(next) else {
                stack.pop();
                active[i] = false;
                done[i] = true;
                continue;
            };
            if dep >= groups.len() {
                return Err("invalid");
            }
            if !done[dep] && !active[dep] {
                active[dep] = true;
                stack.push((dep, 0));
                continue;
            }
            if done[dep] {
                levels[i] = levels[i].max(levels[dep] + 1);
            }
            stack.last_mut().unwrap().1 += 1;
        }
    }
    Ok(levels)
}

pub(crate) fn place(diagram: Diagram) -> Result<[Placement; 1]> {
    let Diagram {
        sizes,
        groups,
        settings: m,
    } = diagram;
    if sizes.len() > 100_000
        || groups.len() > 100_000
        || groups
            .iter()
            .map(|g| g.deps.len() + g.tables.len())
            .sum::<usize>()
            > 500_000
    {
        return Err("limit");
    }
    if m.max_col_h <= 0.0
        || groups
            .iter()
            .flat_map(|g| &g.tables)
            .any(|&i| i >= sizes.len())
    {
        return Err("invalid");
    }
    let levels = levels(&groups)?;
    let mut bands: Vec<Vec<usize>> = vec![Vec::new(); groups.len()];
    for (index, level) in levels.into_iter().enumerate() {
        bands[level].push(index);
    }
    let mut output = Placement {
        tables: Vec::with_capacity(sizes.len()),
        frames: Vec::new(),
        bottom: m.margin,
    };
    let mut x = m.margin;
    for band in bands.into_iter().filter(|band| !band.is_empty()) {
        let mut band_width: f64 = 0.0;
        let mut top = m.margin;
        for index in band {
            let group = &groups[index];
            if group.tables.is_empty() {
                continue;
            }
            let pad = if group.labeled { m.frame_pad } else { 0.0 };
            let y = top + if group.labeled { m.frame_label_h } else { 0.0 };
            let total = group.tables.iter().map(|&i| sizes[i][1]).sum::<f64>()
                + m.gap_y * (group.tables.len() - 1) as f64;
            let count = (total / m.max_col_h).ceil().max(1.0) as usize;
            let target = total / count as f64;

            let mut cursor = x + pad;
            let (mut width, mut height) = (0.0_f64, 0.0);
            let mut bottom = y;
            let mut column = 1;
            for &i in &group.tables {
                let [w, h] = sizes[i];
                if height > 0.0 && height + h > target && column < count {
                    cursor += width + m.gap_inner_x;
                    column += 1;
                    width = 0.0;
                    height = 0.0;
                }
                output.tables.push((i, cursor, y + height));
                width = width.max(w);
                height += h;
                bottom = bottom.max(y + height);
                height += m.gap_y;
            }
            let occupied = cursor + width + pad - x;
            if group.labeled {
                output
                    .frames
                    .push((index, x, y - pad, occupied, bottom - y + 2.0 * pad));
            }
            band_width = band_width.max(occupied);
            output.bottom = output.bottom.max(bottom + pad);
            top = bottom + pad + m.gap_group_y;
        }
        x += band_width + m.gap_group_x;
    }
    Ok([output])
}

#[cfg(test)]
mod tests {
    use super::*;
    fn group(deps: Vec<usize>) -> Group {
        Group {
            tables: vec![],
            deps,
            labeled: false,
        }
    }

    #[test]
    fn only_ignores_back_edges_to_active_groups() {
        assert_eq!(
            levels(&[
                group(vec![1, 2]),
                group(vec![0]),
                group(vec![1]),
                group(vec![2])
            ])
            .unwrap(),
            [2, 0, 1, 2]
        );
        assert_eq!(levels(&[group(vec![1])]), Err("invalid"));
    }

    #[test]
    fn handles_chains_without_recursion() {
        let mut chain: Vec<_> = (1..10_000).map(|i| group(vec![i])).collect();
        chain.push(group(vec![]));
        assert_eq!(levels(&chain).unwrap()[0], 9999);
    }
}
