//! The index and source exporter share one parse. Only the index follows
//! reference definitions. Direct URL positions point into the same events.
use crate::{Result, analysis::standalone, markdown::parse_root};
use markdown::mdast::Node;
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum Event {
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

#[derive(Serialize, Default)]
pub(crate) struct Scan {
    events: Vec<Event>,
    direct: Vec<usize>,
    embeds: Vec<usize>,
}

pub(crate) fn scan(text: String) -> Result<[Scan; 1]> {
    Ok([project(&parse_root(&text)?)?])
}

pub(crate) fn project(root: &Node) -> Result<Scan> {
    let mut stack = vec![(root, false, false)];
    let mut definitions = HashMap::new();
    let mut nodes = Vec::new();
    while let Some((node, container, embed)) = stack.pop() {
        match node {
            Node::Definition(d) => {
                definitions.insert(&d.identifier, &d.url);
            }
            Node::Link(_)
            | Node::Image(_)
            | Node::LinkReference(_)
            | Node::ImageReference(_)
            | Node::Code(_) => nodes.push((node, embed)),
            _ => {}
        }
        if let Some(children) = node.children() {
            let parent = matches!(node, Node::Root(_) | Node::Blockquote(_));
            let preview = container && standalone(node);
            stack.extend(children.iter().rev().map(|child| (child, parent, preview)));
        }
    }
    let mut scan = Scan::default();
    scan.events.reserve(nodes.len());
    let mut budget = 8usize << 20;
    for (node, embed) in nodes {
        let line = node.position().map_or(1, |span| span.start.line);
        let index = scan.events.len();
        let (url, preview, alt) = match node {
            Node::Code(c) => {
                if c.lang.as_deref() == Some("callouth") {
                    scan.direct.push(index);
                }
                scan.events.push(Event::Code {
                    line,
                    lang: c.lang.clone(),
                    meta: c.meta.clone(),
                    value: c.value.clone(),
                });
                continue;
            }
            Node::Link(n) => {
                scan.direct.push(index);
                (Some(&n.url), false, None)
            }
            Node::Image(n) => {
                scan.direct.push(index);
                if embed {
                    scan.embeds.push(index);
                }
                (Some(&n.url), true, Some(n.alt.clone()))
            }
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
            scan.events.push(Event::Reference {
                line,
                url: url.clone(),
                preview,
                alt,
            });
        }
    }
    Ok(scan)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distinguishes_previews_from_inline_images_and_resolved_definitions() {
        let [scan] = scan(
            "![A](one)\n\n> ![B](two)\n\n[![C](three)](document)\n\n[a][id]\n\n[id]: /resolved\n\n~~~callouth\n[other](four)\n~~~".into()
        ).unwrap();
        assert_eq!(scan.direct, [0, 1, 2, 3, 5]);
        assert_eq!(scan.embeds, [0, 1]);
        assert!(matches!(&scan.events[4], Event::Reference { url, .. } if url == "/resolved"));
        assert!(matches!(&scan.events[5], Event::Code { .. }));
    }
}
