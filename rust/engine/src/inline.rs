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

// Search and outlines use labels without formatting. An empty link may acquire
// a term name from the host dictionary, including inside nested emphasis.
fn append_text(node: &Node, output: &mut String) -> bool {
    match node {
        Node::Text(t) => output.push_str(&t.value),
        Node::InlineCode(c) => output.push_str(&c.value),
        Node::Html(h) => output.push_str(&h.value),
        Node::Yaml(y) => output.push_str(&y.value),
        Node::Code(c) => output.push_str(&c.value),
        _ => {
            let before = output.len();
            if let Some(children) = node.children()
                && !children.iter().all(|child| append_text(child, output))
            {
                return false;
            }
            if matches!(node, Node::Link(_)) && before == output.len() {
                return false;
            }
        }
    }
    true
}

pub(crate) fn visible(texts: &[String]) -> Result<Vec<Option<String>>> {
    if texts.len() > 256 || texts.iter().map(String::len).sum::<usize>() > 1 << 20 {
        return Err("limit");
    }
    texts
        .iter()
        .map(|source| {
            let mut text = String::new();
            Ok(append_text(&parse_root(source)?, &mut text).then_some(text))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_indexes_visible_labels_without_links_or_images() {
        let batch = [
            "[**日本語**](file.md) &amp; *test* ![logo](hidden.jpg)",
            "**[](key.termth)**",
            "a\u{0}b",
            "",
        ]
        .map(str::to_owned);
        let rows = visible(&batch).unwrap();
        assert_eq!(rows[0].as_deref(), Some("日本語 & test "));
        assert_eq!(rows[1], None);
        assert_eq!(rows[2].as_deref(), Some("a�b"));
        assert_eq!(rows[3].as_deref(), Some(""));
        assert_eq!(visible(&vec![String::new(); 257]), Err("limit"));
    }
}
