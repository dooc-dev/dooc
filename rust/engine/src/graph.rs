//! Parse graphth into ordered, partially valid models. Forward references
//! are checked only after every declaration and syntax diagnostic.
use crate::{Diagnostic, Result, whitespace};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Serialize)]
struct Node<'a> {
    id: &'a str,
    label: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    region: Option<&'a str>,
}

#[derive(Serialize)]
struct Edge<'a> {
    from: &'a str,
    to: &'a str,
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<&'a str>,
}

#[derive(Serialize)]
struct Region<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<&'a str>,
    nodes: Vec<&'a str>,
}

#[derive(Serialize, Default)]
struct Model<'a> {
    nodes: Vec<Node<'a>>,
    edges: Vec<Edge<'a>>,
    regions: Vec<Region<'a>>,
}

#[derive(Serialize, Default)]
pub(crate) struct Graph<'a> {
    model: Model<'a>,
    errors: Vec<Diagnostic>,
}

fn node(text: &str) -> Option<(&str, &str)> {
    let (id, tail) = text.strip_prefix('[')?.split_once(']')?;
    (!id.contains('[')).then(|| (id.trim_matches(whitespace), tail))
}

fn arrow(tail: &str) -> Option<(&'static str, &str)> {
    [("-->", "dashed"), ("->", "solid"), ("--", "undirected")]
        .into_iter()
        .find_map(|(prefix, kind)| {
            tail.strip_prefix(prefix)
                .map(|rest| (kind, rest.trim_start_matches(whitespace)))
        })
}

fn region(tail: &str) -> (&str, Option<&str>) {
    if let Some(pos) = tail.rfind(whitespace) {
        let last = tail[pos..].trim_start_matches(whitespace);
        if let Some(name) = last.strip_prefix('@').filter(|s| !s.is_empty()) {
            return (tail[..pos].trim_matches(whitespace), Some(name));
        }
    }
    (tail.trim_matches(whitespace), None)
}

const EMPTY: &str = "node id is empty (`[]` is not allowed)";

fn parse(source: &str) -> Result<Graph<'_>> {
    let mut graph = Graph::default();
    let mut declared = HashSet::new();
    let mut regions: HashMap<&str, usize> = HashMap::new();
    let mut seen = HashSet::new();
    let mut lines = Vec::new();
    for (line, raw) in source.split('\n').enumerate() {
        if line > 100_000 {
            return Err("limit");
        }
        let text = raw.trim_matches(whitespace);
        if text.is_empty() || text.starts_with('#') {
            continue;
        }
        let mut err = |message| graph.errors.push(Diagnostic { line, message });
        let unreadable = || {
            format!(
                r##""{text}" is neither a node declaration ("[<id>]: <label> @<region>") nor an edge ("[a] -> [b]") (notes start with "#")"##
            )
        };
        if text.starts_with("```") {
            err(
                "``` is not allowed (write nodes / edges directly inside the graphth code block)"
                    .into(),
            );
            continue;
        }
        let Some((id, tail)) = node(text) else {
            err(unreadable());
            continue;
        };
        let mut cursor = tail.trim_start_matches(whitespace);
        if arrow(cursor).is_none() {
            let (rest, region) = region(tail);
            if !rest.is_empty() && !rest.starts_with(':') {
                err(unreadable());
                continue;
            }
            if id.is_empty() {
                err(EMPTY.into());
                continue;
            }
            let label = rest
                .strip_prefix(':')
                .map_or(id, |s| s.trim_matches(whitespace));
            if label.is_empty() {
                err(format!(
                    "node \"{id}\" has an empty label (omit the \":\" too for no label)"
                ));
                continue;
            }
            if !declared.insert(id) {
                err(format!("node \"{id}\" is declared twice"));
                continue;
            }
            graph.model.nodes.push(Node { id, label, region });
            if let Some(name) = region {
                let i = *regions.entry(name).or_insert_with(|| {
                    let index = graph.model.regions.len();
                    graph.model.regions.push(Region {
                        label: region,
                        nodes: Vec::new(),
                    });
                    index
                });
                graph.model.regions[i].nodes.push(id);
            } else {
                graph.model.regions.push(Region {
                    label: None,
                    nodes: vec![id],
                });
            }
            continue;
        }

        let mut chain = Vec::new();
        let mut from = id;
        while let Some((kind, rest)) = arrow(cursor) {
            let Some((to, tail)) = node(rest) else { break };
            chain.push((from, to, kind));
            from = to;
            cursor = tail.trim_start_matches(whitespace);
        }
        let mut label = cursor.strip_prefix(':').map(|s| s.trim_matches(whitespace));
        if !cursor.is_empty() && label.is_none() {
            err(unreadable());
            continue;
        }
        if label == Some("") {
            err("edge label is empty (`[a] -> [b]: <label>`)".into());
            label = None;
        } else if label.is_some() && chain.len() > 1 {
            err(
                "a chain (`[a] -> [b] -> [c]`) cannot have a label (write each edge separately)"
                    .into(),
            );
            label = None;
        }
        if id.is_empty() || chain.iter().any(|(_, to, _)| to.is_empty()) {
            err(EMPTY.into());
            continue;
        }
        for (from, to, kind) in chain {
            if from == to {
                err(format!("edge to itself (\"{from}\") cannot be drawn"));
                continue;
            }
            let key = if kind == "undirected" {
                if from.encode_utf16().cmp(to.encode_utf16()).is_gt() {
                    format!("{to}|{from}|u")
                } else {
                    format!("{from}|{to}|u")
                }
            } else {
                format!("{from}|{to}")
            };
            if !seen.insert(key) {
                err(format!(
                    "edge between \"{from}\" and \"{to}\" is declared twice"
                ));
                continue;
            }
            graph.model.edges.push(Edge {
                from,
                to,
                kind,
                label,
            });
            lines.push(line);
        }
    }
    for (edge, line) in graph.model.edges.iter().zip(lines) {
        for id in [edge.from, edge.to] {
            if !declared.contains(id) {
                graph.errors.push(Diagnostic {
                    line,
                    message: format!("edge node \"{id}\" is not declared"),
                });
            }
        }
    }
    Ok(graph)
}

pub(crate) fn batch(inputs: &[String]) -> Result<Vec<Graph<'_>>> {
    if inputs.iter().map(String::len).sum::<usize>() > 2 << 20 {
        return Err("limit");
    }
    inputs.iter().map(|source| parse(source)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_forward_references_after_syntax() {
        let result = parse("[A]->[B]--[C]\n[A] @west\n[B]: Test @west\n[B]--[C]\n[A]:").unwrap();
        assert_eq!(result.model.edges.len(), 2);
        assert_eq!(result.model.regions[0].nodes, ["A", "B"]);
        assert_eq!(
            result.errors.iter().map(|d| d.line).collect::<Vec<_>>(),
            [3, 4, 0]
        );
    }
}
