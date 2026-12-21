use crate::{Result, analysis::Analysis, coordinates::Index};
use markdown::{
    ParseOptions,
    mdast::{Node, ReferenceKind},
    to_mdast,
};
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

// A line ending counts as one padding space around a code span. Preserve
// internal line endings verbatim, including CRLF, as mdast does.
fn code_padding(value: &mut String, raw: &str) {
    if !raw.contains(['\r', '\n']) {
        return;
    }
    let original = raw.trim_matches('`');
    if original.trim_matches([' ', '\r', '\n']).is_empty() {
        *value = original.to_owned();
        return;
    }
    // markdown-rs has already stripped padding when both ends were spaces.
    if original.starts_with(' ') && original.ends_with(' ') {
        return;
    }
    if let Some(inner) = value
        .strip_prefix("\r\n")
        .or_else(|| value.strip_prefix([' ', '\n', '\r']))
        && let Some(inner) = inner
            .strip_suffix("\r\n")
            .or_else(|| inner.strip_suffix([' ', '\n', '\r']))
    {
        *value = inner.to_owned();
    }
}

// Setext headings immediately after consecutive reference definitions share
// their starting position in the micromark tokenizer.
fn setext_starts(children: &mut [Node], text: &str) {
    let mut definitions: Option<(usize, usize)> = None;
    for node in children {
        match node {
            Node::Definition(d) => {
                if let Some(span) = &d.position {
                    let first = definitions
                        .take()
                        .filter(|(_, line)| span.start.line == line + 1)
                        .map_or(span.start.offset, |(first, _)| first);
                    definitions = Some((first, span.end.line));
                }
            }
            Node::Heading(h) => {
                if let Some((first, line)) = definitions.take()
                    && let Some(span) = &mut h.position
                    && span.start.line == line + 1
                    && !text[span.start.offset..span.end.offset]
                        .trim_start()
                        .starts_with('#')
                {
                    span.start.offset = first;
                }
            }
            _ => definitions = None,
        }
    }
}

// remark starts block spans at the first content character, and includes
// the escape in the span of a text token. Indented code and HTML retain
// the original leading whitespace.
fn normalize(node: &mut Node, text: &str) {
    let block = matches!(
        node,
        Node::Paragraph(_)
            | Node::Heading(_)
            | Node::Blockquote(_)
            | Node::List(_)
            | Node::ListItem(_)
            | Node::ThematicBreak(_)
            | Node::Table(_)
            | Node::TableRow(_)
            | Node::TableCell(_)
            | Node::Definition(_)
            | Node::FootnoteDefinition(_)
    );
    let literal = matches!(node, Node::Text(_));
    if let Some(span) = node.position_mut() {
        let start = span.start.offset;
        if block {
            let raw = &text[start..span.end.offset];
            span.start.offset += raw.len() - raw.trim_start_matches([' ', '\t']).len();
        } else if literal
            && start > 0
            && text.as_bytes()[start - 1] == b'\\'
            && text
                .as_bytes()
                .get(start)
                .is_some_and(u8::is_ascii_punctuation)
        {
            span.start.offset -= 1;
        }
    }
    let raw = node
        .position()
        .map_or("", |p| &text[p.start.offset..p.end.offset]);
    match node {
        Node::InlineCode(code) => code_padding(&mut code.value, raw),
        Node::ListItem(item) => {
            if item.children.len() < 2 {
                item.spread = false;
            }
            if let Some(span) = &mut item.position
                && let Some(last) = item.children.last().and_then(Node::position)
                && last.end.line < span.end.line
            {
                span.end.offset = last.end.offset;
            }
        }
        Node::LinkReference(link) => {
            if link.reference_kind != ReferenceKind::Full {
                link.label = crate::labels::shortcut(raw);
            }
            crate::labels::identifier(&mut link.identifier, link.label.as_deref())
        }
        Node::ImageReference(image) => {
            if image.reference_kind != ReferenceKind::Full {
                image.label = crate::labels::shortcut(raw);
            }
            crate::labels::identifier(&mut image.identifier, image.label.as_deref())
        }
        Node::Definition(d) => crate::labels::identifier(&mut d.identifier, d.label.as_deref()),
        Node::FootnoteReference(r) => {
            crate::labels::identifier(&mut r.identifier, r.label.as_deref())
        }
        Node::FootnoteDefinition(d) => {
            crate::labels::identifier(&mut d.identifier, d.label.as_deref())
        }
        _ => {}
    }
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
    normalize(node, text);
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
        if children
            .iter()
            .any(|node| matches!(node, Node::Definition(_)))
        {
            setext_starts(children, text);
        }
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
    // Never pass a multiline reference label to markdown-rs. Its link
    // tokenizer can panic on indented continuations. The host uses remark.
    if text.contains("][")
        && text.split_inclusive(['\n', '\r']).any(|line| {
            line.ends_with(['\n', '\r'])
                && line
                    .rsplit_once("][")
                    .is_some_and(|(_, tail)| !tail.contains(']'))
        })
    {
        return Err("invalid");
    }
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
