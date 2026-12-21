use crate::{Result, analysis::Analysis, coordinates::Index};
use markdown::{ParseOptions, mdast::Node, to_mdast};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub(crate) struct Document {
    id: String,
    text: String,
    #[serde(default)]
    analyze: bool,
}

#[derive(Serialize)]
pub(crate) struct Parsed {
    id: String,
    root: Node,
    #[serde(skip_serializing_if = "Option::is_none")]
    analysis: Option<Analysis>,
}

fn positions(
    node: &mut Node,
    text: &str,
    index: &Index,
    budget: &mut usize,
    depth: usize,
    in_link: bool,
) -> Result<()> {
    if depth > 100 || *budget == 0 {
        return Err("limit");
    }
    *budget -= 1;
    // micromark ends a list before the blank line separating it from
    // the next block. markdown-rs includes that line in container spans.
    let phrasing = matches!(
        node,
        Node::Paragraph(_) | Node::Heading(_) | Node::TableCell(_)
    ) && node
        .position()
        .is_some_and(|span| text[span.start.offset..span.end.offset].contains('['));
    let list = matches!(node, Node::List(_) | Node::ListItem(_));
    if let Some(span) = node.position_mut() {
        if list {
            span.end.offset = text[..span.end.offset].trim_end_matches(['\r', '\n']).len();
        }
        for point in [&mut span.start, &mut span.end] {
            let p = index.point(text, point.offset)?;
            point.offset = p.offset;
            point.line = p.line;
            point.column = p.column;
        }
    }
    let in_link = in_link || matches!(node, Node::Link(_) | Node::LinkReference(_));
    if let Some(children) = node.children_mut() {
        if in_link {
            crate::labels::in_link(children);
        } else if phrasing {
            crate::labels::unresolved(children, text, 0, depth);
        }
        for child in children {
            positions(child, text, index, budget, depth + 1, in_link)?;
        }
    }
    Ok(())
}

pub(crate) fn batch(batch: Vec<Document>) -> Result<Vec<Parsed>> {
    let mut budget = 100_000;
    let mut remaining = 1usize << 20;
    batch
        .into_iter()
        .map(|doc| {
            remaining = remaining.checked_sub(doc.text.len()).ok_or("limit")?;
            let (root, analysis) = parse(&doc.text, &mut budget, doc.analyze)?;
            Ok(Parsed {
                id: doc.id,
                root,
                analysis,
            })
        })
        .collect()
}

pub(crate) fn parse_root(input: &str) -> Result<Node> {
    if input.len() > 1 << 20 {
        return Err("limit");
    }
    Ok(parse(input, &mut 100_000, false)?.0)
}

fn parse(input: &str, budget: &mut usize, analyze: bool) -> Result<(Node, Option<Analysis>)> {
    let text = input.strip_prefix('\u{feff}').unwrap_or(input);
    let replaced;
    let text = if text.contains('\0') {
        replaced = text.replace('\0', "�");
        &replaced
    } else {
        text
    };

    let mut options = ParseOptions::gfm();
    options.constructs.frontmatter = text.starts_with("---");
    let mut root = to_mdast(text, &options).map_err(|_| "markdown")?;
    let index = Index::new(text);
    if let Err(code) = positions(&mut root, text, &index, budget, 0, false) {
        // A deeply nested rejected tree must not recurse through Drop.
        let mut stack = vec![root];
        while let Some(mut node) = stack.pop() {
            if let Some(children) = node.children_mut() {
                stack.append(children);
            }
        }
        return Err(code);
    }
    let analysis = analyze
        .then(|| Analysis::new(&root, text, &index))
        .transpose()?;
    Ok((root, analysis))
}
