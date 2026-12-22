//! Three-line-context patches over interned, exact LF-delimited lines.
//! Only line identities and hunk markers cross the binding.
use crate::Result;
use serde::Serialize;
use std::collections::HashSet;

const CONTEXT: usize = 3;
const MAX_LINES: usize = 2_000_000;
const MAX_STATES: usize = 8_000_000;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Hunk {
    old_start: usize,
    old_lines: usize,
    new_start: usize,
    new_lines: usize,
    markers: String,
}

type Pair = [Vec<u32>; 2];
type Point = (usize, usize);

// Myers search. Row d is indexed by the number of removals. A positive
// step adds a line, a negative step removes one. Its magnitude includes
// that edit and the following equal run.
fn script(old: &[u32], new: &[u32]) -> Option<Vec<u8>> {
    let limit = old.len() + new.len();
    let common = |x: usize, y: usize| {
        old[x..]
            .iter()
            .zip(&new[y..])
            .take_while(|(a, b)| a == b)
            .count()
    };
    let prefix = common(0, 0);
    if prefix == old.len() && prefix == new.len() {
        return Some(Vec::new());
    }
    let a = &old[prefix..];
    let b = &new[prefix..];
    // Entirely new, deleted and disjoint documents require no search.
    if a.is_empty()
        || b.is_empty()
        || (a.len() + b.len() > 2048 && {
            let values: HashSet<_> = a.iter().collect();
            !b.iter().any(|item| values.contains(item))
        })
    {
        let mut result = vec![b' '; prefix];
        result.extend(std::iter::repeat_n(b'-', a.len()));
        result.extend(std::iter::repeat_n(b'+', b.len()));
        return Some(result);
    }

    let mut frontier = vec![Some((prefix, prefix))];
    let mut next = Vec::new();
    let mut first = 0;
    let mut max_removed = a.len();
    let mut max_added = b.len();
    let mut rows = Vec::new();
    let mut trail = Vec::<i32>::new();
    for distance in 1..=limit {
        let start = distance.saturating_sub(max_added);
        let end = distance.min(max_removed);
        let previous =
            |i: usize| -> Option<Point> { frontier.get(i.checked_sub(first)?).copied().flatten() };
        next.clear();
        let base = trail.len();
        if base + end + 1 - start > MAX_STATES {
            return None;
        }
        rows.push((base, start));
        for removed in start..=end {
            let addition = previous(removed).filter(|&(_, y)| y < new.len());
            let removal = removed
                .checked_sub(1)
                .and_then(previous)
                .filter(|&(x, _)| x < old.len());
            // Follow the original deletion-first tie break on equal paths.
            let (x, y, sign) = match (removal, addition) {
                (Some((x, y)), Some((other, _))) if x >= other => (x + 1, y, -1),
                (_, Some((x, y))) => (x, y + 1, 1),
                (Some((x, y)), None) => (x + 1, y, -1),
                _ => {
                    trail.push(0);
                    next.push(None);
                    continue;
                }
            };
            let same = common(x, y);
            trail.push(sign * (same as i32 + 1));
            let (x, y) = (x + same, y + same);
            next.push(Some((x, y)));
            // Once a path reaches an edge, paths further outside that edge
            // cannot be shorter. This also bounds long one-sided inserts.
            if x == old.len() {
                max_removed = max_removed.min(removed);
            }
            if y == new.len() {
                max_added = max_added.min(distance - removed);
            }
            if x == old.len() && y == new.len() {
                let mut changes = Vec::with_capacity(limit);
                let mut count = removed;
                for (base, first) in rows.into_iter().rev() {
                    let step = trail[base + count - first];
                    changes.extend(std::iter::repeat_n(b' ', step.unsigned_abs() as usize - 1));
                    changes.push(if step < 0 { b'-' } else { b'+' });
                    count -= usize::from(step < 0);
                }
                changes.extend(std::iter::repeat_n(b' ', prefix));
                changes.reverse();
                return Some(changes);
            }
        }
        first = start;
        std::mem::swap(&mut frontier, &mut next);
    }
    None
}

fn hunks(old: &[u32], new: &[u32]) -> Option<Vec<Hunk>> {
    let changes = script(old, new)?;
    let mut windows = Vec::<std::ops::Range<usize>>::new();
    for (i, kind) in changes.iter().enumerate() {
        if *kind == b' ' {
            continue;
        }
        let start = i.saturating_sub(CONTEXT);
        let end = (i + CONTEXT + 1).min(changes.len());
        if let Some(last) = windows.last_mut()
            && start <= last.end
        {
            last.end = end;
        } else {
            windows.push(start..end);
        }
    }
    let (mut x, mut y, mut cursor) = (0, 0, 0);
    Some(
        windows
            .into_iter()
            .map(|range| {
                x += range.start - cursor;
                y += range.start - cursor;
                cursor = range.end;
                let old_start = x + 1;
                let new_start = y + 1;
                let markers = &changes[range];
                for &marker in markers {
                    x += usize::from(marker != b'+');
                    y += usize::from(marker != b'-');
                }
                Hunk {
                    old_start,
                    new_start,
                    old_lines: x + 1 - old_start,
                    new_lines: y + 1 - new_start,
                    markers: String::from_utf8(markers.to_vec()).expect("ASCII patch markers"),
                }
            })
            .collect(),
    )
}

pub(crate) fn batch(pairs: Vec<Pair>) -> Result<Vec<Option<Vec<Hunk>>>> {
    let mut remaining = MAX_LINES;
    pairs
        .into_iter()
        .map(|[before, after]| {
            remaining = remaining
                .checked_sub(before.len() + after.len())
                .ok_or("limit")?;
            Ok(hunks(&before, &after))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repeated_lines_and_context_windows() {
        let patch = hunks(&[1, 2, 3], &[2, 1, 3]).unwrap();
        assert_eq!(patch[0].markers, "- + ");
        for gap in [6, 7] {
            let mut old = vec![0; gap + 2];
            let mut new = old.clone();
            old[0] = 1;
            new[0] = 2;
            old[gap + 1] = 3;
            new[gap + 1] = 4;
            assert_eq!(
                hunks(&old, &new).unwrap().len(),
                if gap == 6 { 1 } else { 2 }
            );
        }
    }

    #[test]
    fn large_runs_do_not_require_a_quadratic_trace() {
        let mut before = vec![1; 90_000];
        let mut after = before.clone();
        after[40_000] = 2;
        before[40_000] = 3;
        let patch = hunks(&before, &after).unwrap();
        assert_eq!(patch[0].old_start, 39_998);
        assert_eq!(patch[0].markers, "   -+   ");
        assert_eq!(
            script(&vec![0; 40_000], &vec![1; 40_000]).unwrap().len(),
            80_000
        );
        let mut added = vec![2; 40_000];
        added.push(1);
        assert_eq!(script(&[1], &added).unwrap().len(), added.len());
    }

    #[test]
    fn excessive_search_is_bounded() {
        let mut old = vec![1; 5000];
        old.push(0);
        let mut new = vec![2; 5000];
        new.push(0);
        assert!(script(&old, &new).is_none());
    }
}
