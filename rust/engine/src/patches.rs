//! Three-line-context patches over exact LF-delimited lines, retaining CR.
//! Limit the number of search states even for entirely unrelated files.
use crate::Result;
use serde::Serialize;

const MAX_LINES: usize = 1024;
const CONTEXT: usize = 3;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Hunk {
    old_start: usize,
    old_lines: usize,
    new_start: usize,
    new_lines: usize,
    lines: Vec<String>,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Same,
    Add,
    Remove,
}

// Myers search. Row d is indexed by the number of removals, so every entry
// represents one diagonal. Only remember the edit and its following equal run.
fn script(old: &[&str], new: &[&str]) -> Vec<Kind> {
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
        return Vec::new();
    }
    let mut frontier = vec![Some((prefix, prefix))];
    let mut trail = Vec::new();
    for distance in 1..=limit {
        let mut next = vec![None; distance + 1];
        // At most MAX_LINES lines can follow one edit.
        let mut steps = vec![(Kind::Same, 0u16); distance + 1];
        for removed in 0..=distance {
            let addition = frontier
                .get(removed)
                .copied()
                .flatten()
                .filter(|&(_, y)| y < new.len());
            let removal = removed
                .checked_sub(1)
                .and_then(|i| frontier[i])
                .filter(|&(x, _)| x < old.len());
            // On a tie in the new frontier, keep the path that removed first.
            let (x, y, kind) = match (removal, addition) {
                (Some((x, y)), Some((other, _))) if x >= other => (x + 1, y, Kind::Remove),
                (_, Some((x, y))) => (x, y + 1, Kind::Add),
                (Some((x, y)), None) => (x + 1, y, Kind::Remove),
                _ => continue,
            };
            let same = common(x, y);
            steps[removed] = (kind, same as u16);
            next[removed] = Some((x + same, y + same));
            if x + same == old.len() && y + same == new.len() {
                trail.push(steps);
                let mut changes = Vec::with_capacity(limit);
                let mut count = removed;
                for row in trail.into_iter().rev() {
                    let (edit, same) = row[count];
                    changes.extend(std::iter::repeat_n(Kind::Same, same as usize));
                    changes.push(edit);
                    count -= usize::from(edit == Kind::Remove);
                }
                changes.extend(std::iter::repeat_n(Kind::Same, prefix));
                changes.reverse();
                return changes;
            }
        }
        trail.push(steps);
        frontier = next;
    }
    unreachable!("a complete removal and insertion is always possible")
}

fn hunks(old: &[&str], new: &[&str]) -> Vec<Hunk> {
    let changes = script(old, new);
    let mut windows = Vec::<std::ops::Range<usize>>::new();
    for (i, kind) in changes.iter().enumerate() {
        if *kind == Kind::Same {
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
    windows
        .into_iter()
        .map(|range| {
            // Only untouched lines occur between windows.
            x += range.start - cursor;
            y += range.start - cursor;
            cursor = range.end;
            let (a, b) = (x, y);
            let mut lines = Vec::with_capacity(range.len());
            for kind in &changes[range] {
                let (marker, line) = match kind {
                    Kind::Same => (' ', old[x]),
                    Kind::Add => ('+', new[y]),
                    Kind::Remove => ('-', old[x]),
                };
                x += usize::from(*kind != Kind::Add);
                y += usize::from(*kind != Kind::Remove);
                lines.push(format!(
                    "{marker}{}",
                    line.strip_suffix('\n').unwrap_or(line)
                ));
                if !line.ends_with('\n') {
                    lines.push("\\ No newline at end of file".into());
                }
            }
            Hunk {
                old_start: a + 1,
                new_start: b + 1,
                old_lines: x - a,
                new_lines: y - b,
                lines,
            }
        })
        .collect()
}

pub(crate) fn batch(pairs: Vec<[String; 2]>) -> Result<Vec<Vec<Hunk>>> {
    let mut bytes = 4usize << 20;
    let mut work = 4 * MAX_LINES * MAX_LINES;
    pairs
        .into_iter()
        .map(|[before, after]| {
            bytes = bytes
                .checked_sub(before.len() + after.len())
                .ok_or("limit")?;
            let old: Vec<_> = before.split_inclusive('\n').take(MAX_LINES + 1).collect();
            let new: Vec<_> = after.split_inclusive('\n').take(MAX_LINES + 1).collect();
            let count = old.len() + new.len();
            if count > MAX_LINES {
                return Err("limit");
            }
            work = work.checked_sub(count * count).ok_or("limit")?;
            Ok(hunks(&old, &new))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repeated_lines_eof_and_context_windows() {
        let patch = hunks(&["a\n", "b\n", "c"], &["b\n", "a\n", "c"]);
        assert_eq!(
            patch[0].lines,
            ["-a", " b", "+a", " c", "\\ No newline at end of file"]
        );
        for gap in [6, 7] {
            let mut old = vec!["x\r\n"; gap + 2];
            let mut new = old.clone();
            old[0] = "start\n";
            new[0] = "changed\n";
            old[gap + 1] = "last\n";
            new[gap + 1] = "end\n";
            assert_eq!(hunks(&old, &new).len(), if gap == 6 { 1 } else { 2 });
        }
    }
    #[test]
    fn limits_the_search_before_allocating_the_trace() {
        assert_eq!(
            batch(vec![["a\n".repeat(MAX_LINES), "b".into()]]),
            Err("limit")
        );
    }
}
