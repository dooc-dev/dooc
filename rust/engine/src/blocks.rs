//! Lower Markdown to the reader's block model. Inline fields are either plain
//! text or references for the host's canonical Markdown printer. Only semantic
//! fences and file embeds require host settings or file identity.
use crate::analysis::standalone;
use markdown::mdast::Node;
use serde::Serialize;
use std::collections::HashMap;
use unicode_normalization::UnicodeNormalization;

#[derive(Serialize)]
#[serde(untagged)]
enum Inline {
    Plain(String),
    Print(usize),
}

#[derive(Serialize)]
#[serde(untagged)]
enum Item {
    Blocks {
        blocks: Vec<Block>,
    },
    Text {
        text: Vec<Inline>,
        children: Vec<Item>,
        ordered: bool,
    },
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum Content {
    P {
        text: Inline,
    },
    H {
        level: u8,
        text: Inline,
    },
    Quote {
        blocks: Vec<Block>,
    },
    List {
        items: Vec<Item>,
        ordered: bool,
    },
    Table {
        headers: Vec<Inline>,
        rows: Vec<Vec<Inline>>,
    },
    Host {
        index: usize,
    },
}

#[derive(Serialize)]
pub(crate) struct Block {
    line: usize,
    #[serde(flatten)]
    content: Content,
}

// Preorder indices are shared with the rest of the document analysis.
struct Entry<'a> {
    node: &'a Node,
    id: usize,
    children: Vec<Self>,
}

impl<'a> Entry<'a> {
    fn new(node: &'a Node, next: &mut usize) -> Self {
        let id = *next;
        *next += 1;
        let children = node
            .children()
            .into_iter()
            .flatten()
            .map(|child| Self::new(child, next))
            .collect();
        Self { node, id, children }
    }

    fn inline(&self, keep: &mut [bool]) -> Inline {
        if let Some(text) = self
            .node
            .children()
            .and_then(|nodes| crate::phrasing::print(nodes))
        {
            return Inline::Plain(text);
        }
        keep[self.id] = true;
        Inline::Print(self.id)
    }

    fn items(&self, keep: &mut [bool]) -> Vec<Item> {
        self.children
            .iter()
            .map(|item| {
                if item
                    .children
                    .iter()
                    .any(|c| matches!(c.node, Node::Blockquote(_)))
                {
                    return Item::Blocks {
                        blocks: item.blocks(keep),
                    };
                }
                let mut text = Vec::new();
                let mut children = Vec::new();
                let mut ordered = None;
                for child in &item.children {
                    match child.node {
                        Node::Paragraph(_) => text.push(child.inline(keep)),
                        Node::List(list) => {
                            ordered.get_or_insert(list.ordered);
                            children.extend(child.items(keep));
                        }
                        _ => {}
                    }
                }
                Item::Text {
                    text,
                    children,
                    ordered: ordered.unwrap_or_default(),
                }
            })
            .collect()
    }

    fn blocks(&self, keep: &mut [bool]) -> Vec<Block> {
        let mut result = Vec::new();
        for child in &self.children {
            let line = child.node.position().map_or(1, |span| span.start.line);
            let content = match child.node {
                Node::Heading(h) => Content::H {
                    level: h.depth,
                    text: child.inline(keep),
                },
                Node::Blockquote(_) => Content::Quote {
                    blocks: child.blocks(keep),
                },
                Node::Paragraph(_) if !standalone(child.node) => Content::P {
                    text: child.inline(keep),
                },
                Node::Paragraph(_) | Node::Code(_) => {
                    keep[child.id] = true;
                    Content::Host { index: child.id }
                }
                Node::List(list) => Content::List {
                    items: child.items(keep),
                    ordered: list.ordered,
                },
                Node::Table(_) => {
                    let mut rows = child
                        .children
                        .iter()
                        .map(|row| row.children.iter().map(|cell| cell.inline(keep)).collect());
                    Content::Table {
                        headers: rows.next().unwrap_or_default(),
                        rows: rows.collect(),
                    }
                }
                _ => continue,
            };
            result.push(Block { line, content });
        }
        result
    }
}

pub(crate) fn plan(root: &Node, keep: &mut [bool]) -> Vec<Block> {
    Entry::new(root, &mut 0).blocks(keep)
}

fn slugify(label: &str) -> String {
    let mut output = String::new();
    let mut space = false;
    for ch in label.nfkd().flat_map(char::to_lowercase) {
        if ch == ' ' {
            space = true;
        } else if ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-') {
            if space {
                output.push('-');
                space = false;
            }
            output.push(ch);
        }
    }
    output.trim_matches('-').to_string()
}

pub(crate) fn anchors(labels: Vec<String>) -> Vec<String> {
    let mut suffixes = HashMap::new();
    let mut unslugged = 0;
    labels
        .into_iter()
        .map(|label| {
            let mut base = slugify(&label);
            if base.is_empty() {
                unslugged += 1;
                base = format!("section-{unslugged}");
            }
            let mut slug = base.clone();
            let mut suffix = suffixes.get(&base).copied().unwrap_or(0);
            while suffixes.contains_key(&slug) {
                suffix += 1;
                slug = format!("{base}-{suffix}");
            }
            suffixes.insert(base, suffix);
            suffixes.entry(slug.clone()).or_insert(0);
            slug
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn generated_anchors_also_reserve_names() {
        let labels = ["Café", "Cafe", "cafe-1", "東京", "Section 1", "Ｃafe"];
        assert_eq!(
            anchors(labels.map(str::to_string).to_vec()),
            [
                "cafe",
                "cafe-1",
                "cafe-1-1",
                "section-1",
                "section-1-1",
                "cafe-2"
            ]
        );
    }
}
