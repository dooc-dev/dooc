//! Stable indices over immutable host snapshots. Paths reaching this module
//! have already passed the host's file access and ignore checks.
use crate::Result;
use serde::{Deserialize, Serialize};
use std::{cmp::Ordering, collections::HashMap};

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

// Each segment is its rank under the host's numeric, locale-aware comparator.
// Directories precede leaves even if their names would sort after them.
fn path_order(a: &[u32], b: &[u32]) -> Ordering {
    for (i, (left, right)) in a.iter().zip(b).enumerate() {
        if left != right {
            return (i + 1 == a.len())
                .cmp(&(i + 1 == b.len()))
                .then_with(|| left.cmp(right));
        }
    }
    a.len().cmp(&b.len())
}

pub(crate) fn inventory(paths: &[Vec<u32>]) -> Vec<usize> {
    let mut indices: Vec<_> = (0..paths.len()).collect();
    indices.sort_by(|&i, &j| path_order(&paths[i], &paths[j]));
    indices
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
    fn cycles_stop_before_repeating_an_ancestor() {
        let pages=serde_json::from_str::<Vec<Page>>(r#"[{"id":"a","parent":"b","segment":"a"},{"id":"b","parent":"a","segment":"b"},{"id":"c","segment":"a/b"}]"#).unwrap();
        let routes = routes(&pages).unwrap();
        assert_eq!(routes[0].path, "/b/a");
        assert_eq!(routes[1].parents, [0]);
        assert!(routes[1].ambiguous && routes[2].ambiguous);
    }

    #[test]
    fn orders_folders_and_keeps_last_diagnostic() {
        assert_eq!(
            inventory(&[vec![1], vec![2, 3], vec![2, 1], vec![2, 1]]),
            [2, 3, 1, 0]
        );
        let rows = vec![
            ("x".into(), 1, "a".into()),
            ("x".into(), 0, "b".into()),
            ("x".into(), 1, "a".into()),
        ];
        assert_eq!(diagnostics(&Findings { rows }), [1, 2]);
    }
}
