//! Resource scans need a small event stream, without the full syntax tree.
use crate::{Result, markdown::parse_root};
use markdown::mdast::Node;
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Event {
    Code {
        line: usize,
        lang: Option<String>,
        meta: Option<String>,
        value: String,
    },
    Reference {
        line: usize,
        url: String,
        preview: bool,
        alt: Option<String>,
    },
}

pub(crate) fn scan(text: String) -> Result<Vec<Event>> {
    let root = parse_root(&text)?;
    let mut stack = vec![&root];
    let mut definitions = HashMap::new();
    let mut nodes = Vec::new();
    while let Some(node) = stack.pop() {
        match node {
            Node::Definition(d) => {
                definitions.insert(&d.identifier, &d.url);
            }
            Node::Link(_)
            | Node::Image(_)
            | Node::LinkReference(_)
            | Node::ImageReference(_)
            | Node::Code(_) => nodes.push(node),
            _ => {}
        }
        if let Some(children) = node.children() {
            stack.extend(children.iter().rev());
        }
    }
    let mut events = Vec::with_capacity(nodes.len());
    let mut budget = 8usize << 20;
    for node in nodes {
        let line = node.position().map_or(1, |span| span.start.line);
        let (url, preview, alt) = match node {
            Node::Code(c) => {
                events.push(Event::Code {
                    line,
                    lang: c.lang.clone(),
                    meta: c.meta.clone(),
                    value: c.value.clone(),
                });
                continue;
            }
            Node::Link(n) => (Some(&n.url), false, None),
            Node::Image(n) => (Some(&n.url), true, Some(n.alt.clone())),
            Node::LinkReference(n) => (definitions.get(&n.identifier).copied(), false, None),
            Node::ImageReference(n) => (
                definitions.get(&n.identifier).copied(),
                true,
                Some(n.alt.clone()),
            ),
            _ => continue,
        };
        if let Some(url) = url {
            budget = budget.checked_sub(url.len()).ok_or("limit")?;
            events.push(Event::Reference {
                line,
                url: url.clone(),
                preview,
                alt,
            });
        }
    }
    Ok(events)
}
