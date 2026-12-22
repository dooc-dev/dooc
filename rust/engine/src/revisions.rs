//! Pure revision queries. Never transfer working files, Git handles or patch
//! contents. The host resolves indices against the same immutable snapshot.
use crate::Result;
use serde::Deserialize;
use std::{cmp::Reverse, collections::HashMap};

type Version = [u64; 3];

#[derive(Deserialize)]
#[serde(untagged)]
enum Part {
    Exact(u64),
    Symbol(String),
}

#[derive(Deserialize)]
struct Comparison {
    operator: String,
    version: Version,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Selection {
    Pattern { pattern: [Part; 3] },
    Range { comparisons: Vec<Comparison> },
}

#[derive(Deserialize)]
pub(crate) struct History {
    // The first protocol also accepts triples from callers that already parsed them.
    versions: Option<Vec<Version>>,
    labels: Option<Vec<String>>,
    selection: Selection,
}

fn parse_label(label: &str) -> Result<Version> {
    let mut parts = label.split('.');
    let mut version = [0; 3];
    for number in &mut version {
        let part = parts.next().ok_or("invalid")?;
        if part.len() > 16
            || (part.starts_with('0') && part.len() > 1)
            || !part.as_bytes().first().is_some_and(u8::is_ascii_digit)
        {
            return Err("invalid");
        }
        *number = part.parse::<u64>().map_err(|_| "invalid")?;
        if *number > (1 << 53) - 1 {
            return Err("invalid");
        }
    }
    if parts.next().is_some() {
        return Err("invalid");
    }
    Ok(version)
}

pub(crate) fn select(history: History) -> Result<Vec<usize>> {
    let mut rows: Vec<_> = match (history.labels, history.versions) {
        (Some(labels), None) => labels
            .iter()
            .enumerate()
            .map(|(i, label)| Ok((i, parse_label(label)?)))
            .collect::<Result<_>>()?,
        (None, Some(parts)) => parts.into_iter().enumerate().collect(),
        _ => return Err("invalid"),
    };
    match history.selection {
        Selection::Range { comparisons } => {
            for condition in comparisons {
                let v = condition.version;
                match condition.operator.as_str() {
                    ">=" => rows.retain(|(_, p)| *p >= v),
                    "<=" => rows.retain(|(_, p)| *p <= v),
                    ">" => rows.retain(|(_, p)| *p > v),
                    "<" => rows.retain(|(_, p)| *p < v),
                    "=" => rows.retain(|(_, p)| *p == v),
                    _ => return Err("invalid"),
                }
            }
        }
        Selection::Pattern { pattern } => {
            for (i, part) in pattern.into_iter().enumerate() {
                match part {
                    Part::Exact(n) => rows.retain(|(_, p)| p[i] == n),
                    Part::Symbol(s) if s == "*" => {}
                    Part::Symbol(s) if s == "latest" => {
                        // Resolve each parent independently, after earlier filters.
                        let parent = |v: &Version| match i {
                            0 => [0, 0],
                            1 => [v[0], 0],
                            _ => [v[0], v[1]],
                        };
                        let mut maxima = HashMap::new();
                        for (_, parts) in &rows {
                            let v = maxima.entry(parent(parts)).or_insert(0);
                            *v = (*v).max(parts[i]);
                        }
                        rows.retain(|(_, v)| v[i] == maxima[&parent(v)]);
                    }
                    _ => return Err("invalid"),
                }
            }
        }
    }
    rows.sort_by_key(|(_, parts)| Reverse(*parts));
    Ok(rows.into_iter().map(|(i, _)| i).collect())
}

// Metadata IDs are scoped to a snapshot pair. Their numeric order has no meaning.
type File = [u32; 3]; // content, mode, link target
type Row = (String, Option<File>, Option<File>);

#[derive(Deserialize)]
pub(crate) struct Snapshots {
    files: Vec<Row>,
}

pub(crate) fn changes(snapshots: &Snapshots) -> Vec<[Option<&str>; 2]> {
    let mut removed = HashMap::new();
    let mut added = HashMap::new();
    let mut changes = Vec::new();
    for (name, before, after) in &snapshots.files {
        let path = name.as_str();
        let (index, hash) = match (before, after) {
            (Some(old), Some(new)) => {
                if old != new {
                    changes.push([Some(path), Some(path)]);
                }
                continue;
            }
            (Some(old), None) => (&mut removed, old[0]),
            (None, Some(new)) => (&mut added, new[0]),
            (None, None) => continue,
        };
        // Only a unique removal and addition with equal content form a rename.
        index
            .entry(hash)
            .and_modify(|entry| *entry = None)
            .or_insert(Some(path));
    }
    for (name, before, after) in &snapshots.files {
        let path = name.as_str();
        match (before, after) {
            (Some([hash, ..]), None) => {
                let rename = if removed[hash].is_some() {
                    added.get(hash).copied().flatten()
                } else {
                    None
                };
                changes.push([Some(path), rename]);
            }
            (None, Some([hash, ..]))
                if added[hash].is_none() || !matches!(removed.get(hash), Some(Some(_))) =>
            {
                changes.push([None, Some(path)]);
            }
            _ => {}
        }
    }
    // JavaScript's Array.sort orders by UTF-16 code units, including astral names.
    changes.sort_unstable_by(|a, b| {
        let a = a[0].or(a[1]).unwrap();
        let b = b[0].or(b[1]).unwrap();
        a.encode_utf16().cmp(b.encode_utf16())
    });
    changes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn latest_is_relative_and_duplicates_are_stable() {
        let history = serde_json::from_str(r#"{"versions":[[1,8,2],[2,3,1],[1,8,2],[1,7,5]],"selection":{"pattern":["*","latest","latest"]}}"#).unwrap();
        assert_eq!(select(history), Ok(vec![1, 0, 2]));
        let labels = serde_json::from_str(r#"{"labels":["1.8.2","2.3.1","1.8.2","1.7.5"],"selection":{"pattern":["*","latest","latest"]}}"#).unwrap();
        assert_eq!(select(labels), Ok(vec![1, 0, 2]));
    }

    #[test]
    fn version_labels_require_three_canonical_safe_integers() {
        assert_eq!(
            parse_label("0.9007199254740991.12"),
            Ok([0, 9_007_199_254_740_991, 12])
        );
        for label in [
            "0.1",
            "0..2",
            "00.1.2",
            "+1.2.3",
            "1.0.-0",
            "0.0.0.1",
            "1.0.０",
            "0.0.1\n",
            "1.2.9007199254740992",
            "10000000000000000.0.1",
        ] {
            assert_eq!(parse_label(label), Err("invalid"), "{label}");
        }
        let both = serde_json::from_str(
            r#"{"labels":[],"versions":[],"selection":{"pattern":["*","*","*"]}}"#,
        )
        .unwrap();
        assert_eq!(select(both), Err("invalid"));
    }

    #[test]
    fn unique_renames_and_ambiguous_additions() {
        let old = Some([1, 2, 0]);
        let same = Some([2, 2, 0]);
        let snapshots = Snapshots {
            files: vec![
                ("d".into(), old, None),
                ("e".into(), same, None),
                ("a".into(), None, old),
                ("\u{e000}".into(), None, same),
                ("😀".into(), None, same),
                ("mode".into(), old, Some([1, 3, 0])),
                ("link".into(), same, Some([2, 2, 4])),
                ("unchanged".into(), same, same),
            ],
        };
        assert_eq!(
            changes(&snapshots),
            vec![
                [Some("d"), Some("a")],
                [Some("e"), None],
                [Some("link"), Some("link")],
                [Some("mode"), Some("mode")],
                [None, Some("😀")],
                [None, Some("\u{e000}")],
            ]
        );
    }
}
