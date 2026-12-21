use crate::{Result, markdown::parse_root};
use markdown::mdast::Node;
use serde::Serialize;

#[derive(Serialize)]
pub(crate) struct Segment {
    pub(crate) kind: &'static str,
    pub(crate) text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) children: Option<Vec<Segment>>,
}

fn segments(node: Node, out: &mut Vec<Segment>, budget: &mut usize) -> Result<()> {
    let (kind, text, children, url) = match node {
        Node::Text(t) => ("text", t.value, None, None),
        Node::InlineCode(c) => ("code", c.value, None, None),
        Node::Html(h) => ("text", h.value, None, None),
        Node::Yaml(y) => ("text", y.value, None, None),
        Node::Code(c) => ("text", c.value, None, None),
        mut parent => {
            let Some(nodes) = parent.children_mut().map(std::mem::take) else {
                return Ok(());
            };
            let (kind, url) = match parent {
                Node::Strong(_) => ("strong", None),
                Node::Emphasis(_) => ("emphasis", None),
                Node::Link(link) => ("link", Some(link.url)),
                _ => {
                    for child in nodes {
                        segments(child, out, budget)?;
                    }
                    return Ok(());
                }
            };
            let mut children = Vec::new();
            for child in nodes {
                segments(child, &mut children, budget)?;
            }
            let text = children.iter().map(|c| c.text.as_str()).collect();
            let formatted = kind != "link" || children.iter().any(|c| c.kind != "text");
            (kind, text, formatted.then_some(children), url)
        }
    };
    *budget = budget.checked_sub(text.len()).ok_or("limit")?;
    out.push(Segment {
        kind,
        text,
        children,
        url,
    });
    Ok(())
}

pub(crate) fn parse(text: String) -> Result<Vec<Segment>> {
    let mut output = Vec::new();
    let mut budget = 8usize << 20;
    segments(parse_root(&text)?, &mut output, &mut budget)?;
    Ok(output)
}
