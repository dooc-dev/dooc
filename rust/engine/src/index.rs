//! Stable indices over immutable host snapshots. Logical paths are strings.
//! Only the host can check permissions or read the associated files.
use crate::Result;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

type Source = (String, Option<String>);

#[derive(Deserialize)]
pub(crate) struct Sources {
    previous: Vec<Source>,
    current: Vec<Source>,
}

// A document from another included manifest can have the same text but a
// different base for links. Reordering or renaming its title is harmless.
pub(crate) fn retained(sources: &Sources) -> Vec<usize> {
    let active: HashMap<_, _> = sources
        .current
        .iter()
        .map(|(file, origin)| (file, origin))
        .collect();
    sources
        .previous
        .iter()
        .enumerate()
        .filter_map(|(index, (file, origin))| (active.get(file) == Some(&origin)).then_some(index))
        .collect()
}

#[derive(Deserialize)]
pub(crate) struct Page {
    id: String,
    parent: Option<String>,
    segment: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct Route {
    path: String,
    parents: Vec<usize>,
    ambiguous: bool,
}

pub(crate) fn routes(pages: &[Page]) -> Result<Vec<Route>> {
    let by_id: HashMap<_, _> = pages
        .iter()
        .enumerate()
        .map(|(i, p)| (p.id.as_str(), i))
        .collect();
    let mut visits = vec![usize::MAX; pages.len()];
    let mut routes = Vec::with_capacity(pages.len());
    let mut remaining = 8usize << 20;
    for (i, page) in pages.iter().enumerate() {
        let current = by_id[page.id.as_str()];
        let mut node = current;
        let mut parents = Vec::new();
        visits[node] = i;
        while let Some(&parent) = pages[node].parent.as_deref().and_then(|p| by_id.get(p)) {
            if visits[parent] == i {
                break;
            }
            visits[parent] = i;
            remaining = remaining.checked_sub(8).ok_or("limit")?;
            parents.push(parent);
            node = parent;
        }
        parents.reverse();
        let mut path = String::from("/");
        let mut first = true;
        for &j in parents.iter().chain([&current]) {
            if let Some(segment) = &pages[j].segment {
                remaining = remaining.checked_sub(segment.len() + 1).ok_or("limit")?;
                if !first {
                    path.push('/');
                }
                path.push_str(segment);
                first = false;
            }
        }
        routes.push(Route {
            path,
            parents,
            ambiguous: false,
        });
    }
    let mut seen = HashMap::new();
    for i in 0..routes.len() {
        if let Some(prev) = seen.insert(routes[i].path.clone(), i) {
            routes[prev].ambiguous = true;
            routes[i].ambiguous = true;
        }
    }
    Ok(routes)
}

pub(crate) fn inventory(mut paths: Vec<Vec<u32>>) -> Result<Vec<usize>> {
    // A bounded request cannot contain 2^31 distinct names. Use the high bit
    // of each final rank to order leaves after every directory at that depth.
    const LEAF: u32 = 1 << 31;
    for path in &mut paths {
        if path.iter().any(|&rank| rank >= LEAF) {
            return Err("invalid");
        }
        *path.last_mut().ok_or("invalid")? |= LEAF;
    }
    let mut indices: Vec<_> = (0..paths.len()).collect();
    indices.sort_by(|&i, &j| paths[i].cmp(&paths[j]));
    Ok(indices)
}

#[derive(Deserialize)]
pub(crate) struct Findings {
    // The host supplies its exact JSON key, including nulls and escaping.
    rows: Vec<(String, i64, String)>,
}

pub(crate) fn diagnostics(findings: &Findings) -> Vec<usize> {
    let rows = &findings.rows;
    let mut last = HashMap::new();
    for (i, (_, _, key)) in rows.iter().enumerate() {
        last.insert(key, i);
    }
    let mut indices: Vec<_> = last.into_values().collect();
    indices.sort_unstable_by(|&i, &j| {
        let (file, line, key) = &rows[i];
        let (other, position, identity) = &rows[j];
        file.encode_utf16()
            .cmp(other.encode_utf16())
            .then_with(|| line.cmp(position))
            .then_with(|| key.encode_utf16().cmp(identity.encode_utf16()))
    });
    indices
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retains_only_unchanged_source_contexts_in_prior_order() {
        let sources: Sources = serde_json::from_str(
            r#"{
            "previous":[["a",null],["b","old"],["c","here"],["d",null]],
            "current":[["c","here"],["x",null],["b","old"],["b","new"],["a",null]]
        }"#,
        )
        .unwrap();
        assert_eq!(retained(&sources), [0, 2]);
    }

    #[test]
    fn cycles_stop_before_repeating_an_ancestor() {
        let pages=serde_json::from_str::<Vec<Page>>(r#"[{"id":"a","parent":"b","segment":"a"},{"id":"b","parent":"a","segment":"b"},{"id":"c","segment":"a/b"}]"#).unwrap();
        let routes = routes(&pages).unwrap();
        assert_eq!(routes[0].path, "/b/a");
        assert_eq!(routes[1].parents, [0]);
        assert!(routes[1].ambiguous && routes[2].ambiguous);
    }

    #[test]
    fn orders_folders_and_keeps_ties_stable() {
        let paths = vec![vec![1], vec![2, 3], vec![2, 1], vec![2, 1]];
        assert_eq!(inventory(paths), Ok(vec![2, 3, 1, 0]));
        assert_eq!(inventory(vec![]), Ok(vec![]));
    }

    #[test]
    fn rejects_empty_paths_and_reserved_ranks() {
        assert_eq!(inventory(vec![vec![]]), Err("invalid"));
        assert_eq!(inventory(vec![vec![1 << 31, 1]]), Err("invalid"));
        assert_eq!(inventory(vec![vec![0, u32::MAX]]), Err("invalid"));
        assert_eq!(
            inventory(vec![vec![0], vec![(1 << 31) - 1, 0]]),
            Ok(vec![1, 0])
        );
    }

    #[test]
    fn orders_a_directory_before_a_leaf_even_when_their_names_match() {
        // The leaf b and the directory in b/x must not create a cycle with a.
        let paths = vec![vec![2], vec![2, 3], vec![1]];
        assert_eq!(inventory(paths), Ok(vec![1, 2, 0]));
    }

    #[test]
    fn keeps_last_diagnostic() {
        let rows = vec![
            ("x".into(), 1, "a".into()),
            ("x".into(), 0, "b".into()),
            ("x".into(), 1, "a".into()),
        ];
        assert_eq!(diagnostics(&Findings { rows }), [1, 2]);
    }
}
