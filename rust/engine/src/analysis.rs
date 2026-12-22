//! Preorder indices let all consumers of one plan share the same nodes. Only
//! return subtrees used by host checks, semantic blocks or the inline printer.
use crate::whitespace;
use crate::{Result, coordinates::Index};
use markdown::mdast::Node;

use serde::Serialize;

#[derive(Serialize)]
#[serde(untagged)]
enum Check {
    Message(String),
    Host { index: usize, top: bool },
}

#[derive(Serialize)]
#[serde(untagged)]
enum Prose {
    Code(usize),
    Segment {
        text: String,
        line: usize,
        column: usize,
    },
}

#[derive(Serialize, Default)]
pub(crate) struct Analysis {
    checks: Vec<Check>,
    embeds: Vec<usize>,
    links: Vec<usize>,
    prose: Vec<Prose>,
    count: usize,
    blocks: Vec<crate::blocks::Block>,
}

#[derive(Serialize)]
pub(crate) struct Page {
    #[serde(flatten)]
    analysis: Analysis,
    scan: crate::resources::Scan,
    fragments: Vec<(usize, Node)>,
}

// Descendants of a retained node already travel with it. Skip their indices
// without cloning or emitting the same link or image twice.
fn collect(node: Node, keep: &[bool], next: &mut usize, out: &mut Vec<(usize, Node)>) {
    fn count(node: &Node) -> usize {
        1 + node
            .children()
            .into_iter()
            .flatten()
            .map(count)
            .sum::<usize>()
    }
    let index = *next;
    if keep[index] {
        *next += count(&node);
        out.push((index, node));
    } else {
        *next += 1;
        let mut node = node;
        if let Some(children) = node.children_mut() {
            for child in children.drain(..) {
                collect(child, keep, next, out);
            }
        }
    }
}

fn line(node: &Node) -> usize {
    node.position().map_or(1, |p| p.start.line)
}

fn directive(source: &str) -> bool {
    source.split('\n').any(|line| {
        let Some(tail) = line.trim_start_matches([' ', '\t']).strip_prefix("::") else {
            return false;
        };
        let word = tail.trim_start_matches(':');
        let rest = word.trim_start_matches(|c: char| c.is_ascii_lowercase());
        rest.len() < word.len()
            && !rest.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_')
    })
}

// CommonMark and GFM nodes outside the dooc dialect. MDX and math are disabled.
fn unsupported(node: &Node) -> Option<&'static str> {
    match node {
        Node::FootnoteDefinition(_) => Some("footnoteDefinition"),
        Node::FootnoteReference(_) => Some("footnoteReference"),
        Node::ImageReference(_) => Some("imageReference"),
        Node::LinkReference(_) => Some("linkReference"),
        Node::ThematicBreak(_) => Some("thematicBreak"),
        Node::Definition(_) => Some("definition"),
        Node::Break(_) => Some("break"),
        Node::Html(_) => Some("html"),
        Node::Delete(_) => Some("delete"),
        _ => None,
    }
}

fn prose(node: &Node, parts: &mut Vec<String>) {
    if let Some(children) = node.children() {
        for child in children {
            match child {
                Node::Text(t) if !matches!(node, Node::Link(link) if t.value == link.url) => {
                    parts.push(t.value.clone())
                }
                Node::Image(i) if !i.alt.is_empty() => parts.push(i.alt.clone()),
                _ => prose(child, parts),
            }
        }
    }
}

pub(crate) fn standalone(node: &Node) -> bool {
    matches!(node,Node::Paragraph(p) if p.children.iter().all(|child|match child {
        Node::Image(_) => true, Node::Text(t) => t.value.chars().all(whitespace), _=>false,
    }) && p.children.iter().any(|child|matches!(child,Node::Image(_))))
}

impl Page {
    pub(crate) fn new(root: Node, text: &str, index: &Index) -> Result<Self> {
        let mut plan = Analysis::default();
        if matches!(
            root.children().and_then(|nodes| nodes.first()),
            Some(Node::Yaml(_))
        ) {
            plan.checks.push(Check::Message(
                "front-matter (---) is not supported; set the title in dooc.yaml".into(),
            ));
        }
        plan.walk(&root, None, false, text, index)?;
        let mut keep = vec![false; plan.count];
        for check in &plan.checks {
            if let Check::Host { index, .. } = check {
                keep[*index] = true;
            }
        }
        plan.blocks = crate::blocks::plan(&root, &mut keep);
        let scan = crate::resources::project(&root)?;
        let mut fragments = Vec::new();
        collect(root, &keep, &mut 0, &mut fragments);
        Ok(Self {
            analysis: plan,
            scan,
            fragments,
        })
    }
}

impl Analysis {
    fn walk(
        &mut self,
        node: &Node,
        parent: Option<&Node>,
        embed: bool,
        source: &str,
        coordinates: &Index,
    ) -> Result<()> {
        let index = self.count;
        self.count += 1;
        let top = matches!(parent, Some(Node::Root(_)));
        let line = line(node);
        let error = |message: &str| Check::Message(format!("L{line}: {message}"));
        if let Some(kind) = unsupported(node) {
            let hint = if kind == "html" {
                r#" (put "<" inside backticks or escape it as "\<")"#
            } else {
                ""
            };
            self.checks
                .push(error(&format!("{kind} is outside the dialect{hint}")));
        }
        match node {
            Node::Text(t) if t.value.contains("::") => {
                if let Some(span) = node.position() {
                    let start = coordinates.point_at_utf16(source, span.start.offset)?.byte;
                    let end = coordinates.point_at_utf16(source, span.end.offset)?.byte;
                    if directive(&source[start..end]) {
                        self.checks.push(error("removed directive; use Markdown file links or callouth / schemath / graphth / termth code fences"));
                    }
                }
            }
            Node::ListItem(item) => {
                for child in &item.children {
                    let kind = match child {
                        Node::Paragraph(_) | Node::List(_) | Node::Blockquote(_) => continue,
                        Node::Heading(_) => "heading",
                        Node::Code(_) => "code",
                        Node::Table(_) => "table",
                        _ => unsupported(child).ok_or("unsupported")?,
                    };
                    self.checks.push(Check::Message(format!("L{}: {kind} is not allowed directly under listItem (paragraph / list / quote only)", self::line(child))));
                }
            }
            Node::Code(code) => {
                self.checks.push(Check::Host { index, top });
                self.prose.push(Prose::Code(index));
                if code.lang.as_deref() == Some("callouth") {
                    self.links.push(index);
                }
            }
            Node::Link(_) => {
                self.links.push(index);
                self.checks.push(Check::Host { index, top });
            }
            Node::Image(_) if embed => {
                self.embeds.push(index);
                self.checks.push(Check::Host { index, top });
            }
            Node::Image(_) => self
                .checks
                .push(error("file previews must occupy a standalone paragraph")),
            Node::Heading(_) | Node::Paragraph(_) | Node::TableCell(_) => {
                let mut parts = Vec::new();
                prose(node, &mut parts);
                if !parts.is_empty() {
                    self.prose.push(Prose::Segment {
                        text: parts.join(" "),
                        line,
                        column: node.position().map_or(1, |p| p.start.column),
                    });
                }
            }
            _ => {}
        }
        if let Some(children) = node.children() {
            let embedded = (top || matches!(parent, Some(Node::Blockquote(_)))) && standalone(node);
            for child in children {
                self.walk(child, Some(node), embedded, source, coordinates)?;
            }
        }
        Ok(())
    }
}
