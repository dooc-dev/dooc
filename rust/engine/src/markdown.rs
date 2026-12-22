use crate::{Result, analysis::Page, coordinates::Index};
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
    #[serde(default)]
    callout: bool,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum Parsed {
    Tree { id: String, root: Node },
    Plan { id: String, analysis: Page },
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
fn normalize(node: &mut Node, text: &str, task_marker: Option<usize>) {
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
    let task = task_marker.filter(|_| matches!(node, Node::Paragraph(_)));
    let leading_text =
        matches!(node, Node::Paragraph(p) if matches!(p.children.first(), Some(Node::Text(_))));
    if let Some(span) = node.position_mut() {
        let start = span.start.offset;
        if let Some(marker) = task {
            // GFM consumes one space after a checkbox. The paragraph only
            // advances past it when the remaining text token is nonempty.
            if !leading_text {
                span.start.offset = marker;
            }
        } else if block {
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

// Container spans stop before trailing blank lines. Preserve all horizontal
// whitespace on the last authored line, even after an empty item marker.
fn container_end(raw: &str) -> usize {
    let content = raw.trim_end_matches([' ', '\t', '\r', '\n']).len();
    raw[content..]
        .find(['\r', '\n'])
        .map_or(raw.len(), |end| content + end)
}

fn finish_container(node: &mut Node) {
    let (children, position, spread) = match node {
        Node::List(n) => (&n.children, &mut n.position, Some(&mut n.spread)),
        Node::ListItem(n) => (&n.children, &mut n.position, Some(&mut n.spread)),
        Node::Blockquote(n) => (&n.children, &mut n.position, None),
        Node::FootnoteDefinition(n) => (&n.children, &mut n.position, None),
        _ => return,
    };
    // A final indented code block can own whitespace-only lines.
    if let Some(span) = position
        && let Some(last) = children.last().and_then(Node::position)
        && last.end.offset > span.end.offset
    {
        span.end = last.end.clone();
    }
    // Only gaps between immediate children make a list or item loose.
    if let Some(spread) = spread {
        *spread = children.windows(2).any(|pair| {
            matches!((pair[0].position(), pair[1].position()),
                (Some(a), Some(b)) if a.end.line + 1 < b.start.line)
        });
    }
}

fn positions(
    node: &mut Node,
    text: &str,
    index: &Index,
    budget: &mut usize,
    depth: usize,
    in_link: bool,
    task_marker: Option<usize>,
) -> Result<()> {
    if depth > 100 || *budget == 0 {
        return Err("limit");
    }
    *budget -= 1;
    normalize(node, text, task_marker);
    let mut marker = match node {
        Node::ListItem(item) if item.checked.is_some() => item.position.as_ref().and_then(|span| {
            let start = span.start.offset;
            text[start..span.end.offset].find('[').map(|n| start + n)
        }),
        _ => None,
    };
    let phrasing = matches!(
        node,
        Node::Paragraph(_) | Node::Heading(_) | Node::TableCell(_)
    ) && node
        .position()
        .is_some_and(|span| text[span.start.offset..span.end.offset].contains('['));
    let container = matches!(
        node,
        Node::List(_) | Node::ListItem(_) | Node::Blockquote(_) | Node::FootnoteDefinition(_)
    );
    if let Some(span) = node.position_mut() {
        if container {
            let start = span.start.offset;
            span.end.offset = start + container_end(&text[start..span.end.offset]);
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
            positions(
                child,
                text,
                index,
                budget,
                depth + 1,
                in_link,
                marker.take(),
            )?;
        }
    }
    if container {
        finish_container(node);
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
            parse(&doc.text, &mut budget, |root, text, index| {
                let id = doc.id;
                if doc.analyze && (!doc.callout || callout_body(&root)) {
                    let analysis = Page::new(root, text, index)?;
                    Ok(Parsed::Plan { id, analysis })
                } else {
                    Ok(Parsed::Tree { id, root })
                }
            })
        })
        .collect()
}

// An unsupported callout still has a partial body and ordered errors. Let
// the host visitor report them against the same full tree without reparsing.
fn callout_body(node: &Node) -> bool {
    match node {
        Node::Root(_) | Node::ListItem(_) => node.children().is_some_and(|children| {
            children.iter().all(|child| {
                matches!(child, Node::Paragraph(_) | Node::List(_)) && callout_body(child)
            })
        }),
        Node::Paragraph(_)
        | Node::List(_)
        | Node::Strong(_)
        | Node::Emphasis(_)
        | Node::Link(_) => node
            .children()
            .is_some_and(|children| children.iter().all(callout_body)),
        Node::Text(_) | Node::InlineCode(_) => true,
        _ => false,
    }
}

pub(crate) fn parse_root(input: &str) -> Result<Node> {
    if input.len() > 1 << 20 {
        return Err("limit");
    }
    parse(input, &mut 100_000, |root, _, _| Ok(root))
}

// Avoid speculative parsing of an unfinished YAML fence. The upstream
// tokenizer can lose a following list when it rewinds the failed attempt.
fn frontmatter(text: &str) -> bool {
    if !text.starts_with("---") {
        return false;
    }
    let mut lines = text
        .split(['\r', '\n'])
        .map(|line| line.trim_end_matches([' ', '\t']));
    lines.next() == Some("---") && lines.any(|line| line == "---")
}

// Closing a list while its code fence is open can unbalance markdown-rs
// events. Protect direct binding requests as well as the host parser.
fn ambiguous_fence(text: &str) -> bool {
    if !text.contains("~~~") && !text.contains("```") {
        return false;
    }
    let mut closing: Option<(&str, &str)> = None;
    for line in text.split(['\r', '\n']) {
        if let Some((indent, marker)) = closing {
            let trimmed = line.trim_end_matches([' ', '\t']);
            if !trimmed.is_empty() && !line.starts_with(indent) {
                return true;
            }
            if trimmed == marker {
                closing = None;
            }
            continue;
        }
        let prefix = |c: char| c.is_ascii_digit() || " \t>+-*.)".contains(c);
        let mut rest = line.trim_start_matches(prefix);
        if let Some(note) = rest.strip_prefix("[^")
            && let Some((_, tail)) = note.split_once("]:")
        {
            rest = tail.trim_start_matches(prefix);
        }
        if rest.len() == line.len() || !(rest.starts_with("~~~") || rest.starts_with("```")) {
            continue;
        }
        let indent = &line[..line.len() - rest.len()];
        if !indent.trim_matches([' ', '\t']).is_empty() {
            return true;
        }
        let marker = rest.as_bytes()[0] as char;
        let end = line.len() - rest.trim_start_matches(marker).len();
        closing = Some((indent, &line[..end]));
    }
    closing.is_some()
}

fn parse<T>(
    input: &str,
    budget: &mut usize,
    finish: impl FnOnce(Node, &str, &Index) -> Result<T>,
) -> Result<T> {
    let text = input.strip_prefix('\u{feff}').unwrap_or(input);
    if ambiguous_fence(text) {
        return Err("invalid");
    }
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
    options.constructs.frontmatter = frontmatter(text);
    let mut root = to_mdast(text, &options).map_err(|_| "markdown")?;
    let index = Index::new(text);
    if let Err(code) = positions(&mut root, text, &index, budget, 0, false, None) {
        // A deeply nested rejected tree must not recurse through Drop.
        let mut stack = vec![root];
        while let Some(mut node) = stack.pop() {
            if let Some(children) = node.children_mut() {
                stack.append(children);
            }
        }
        return Err(code);
    }
    finish(root, text, &index)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn container_spans_keep_authored_spaces_and_indented_code() {
        let root = parse_root("- 🚲  \r\n  - x  \r\n   ").unwrap();
        let list = &root.children().unwrap()[0];
        let item = &list.children().unwrap()[0];
        let nested = &item.children().unwrap()[1];
        for node in [list, item, nested, &nested.children().unwrap()[0]] {
            let end = &node.position().unwrap().end;
            assert_eq!((end.line, end.column, end.offset), (2, 8, 15));
        }
        for (input, offset) in [
            ("- a\n  > q\n  ", 9),
            ("[^one]: hi\n \n", 10),
            ("- a\n\n      code\n      \n", 22),
            ("-  \n  ", 3),
        ] {
            let root = parse_root(input).unwrap();
            assert_eq!(
                root.children().unwrap()[0].position().unwrap().end.offset,
                offset,
                "{input:?}"
            );
        }
    }

    #[test]
    fn loose_lists_and_loose_items_use_separate_gaps() {
        for (input, list_spread, item_spread) in [
            ("- -\n- t", false, false),
            ("- a\n  # heading\n\n\n- b", true, false),
            ("- a\n\n  > q\n- b", false, true),
            ("- a\n\n  # heading\n\n- b", true, true),
        ] {
            let root = parse_root(input).unwrap();
            let Node::List(list) = &root.children().unwrap()[0] else {
                panic!()
            };
            let Node::ListItem(item) = &list.children[0] else {
                panic!()
            };
            assert_eq!(
                (list.spread, item.spread),
                (list_spread, item_spread),
                "{input:?}"
            );
        }
    }

    #[test]
    fn incomplete_fences_never_enter_an_unbalanced_tokenizer() {
        for input in [
            "1) ~~~\n- next",
            "- a\n  ```js\n1. b",
            "> - ~~~\n> 2. next",
            "[^x]: 1. ```\n- b",
        ] {
            assert_eq!(parse_root(input).unwrap_err(), "invalid");
        }
        for eol in ["\n", "\r\n", "\r"] {
            let open = format!("\u{feff}---{eol}{eol}- next");
            let root = parse_root(&open).unwrap();
            assert!(matches!(
                root.children().unwrap()[0],
                Node::ThematicBreak(_)
            ));
            let root = parse_root(&format!("{open}{eol}---  ")).unwrap();
            assert!(matches!(root.children().unwrap()[0], Node::Yaml(_)));
        }
        assert!(parse_root("- item\n\n~~~text\nok\n~~~").is_ok());
    }

    #[test]
    fn task_paragraphs_preserve_the_first_authored_column() {
        for (task, column) in [
            ("- [ ]  padded", 7),
            ("- [ ] \t🐾", 7),
            ("1. [x] [link](guide.md)", 4),
            ("- [X]\t**bold**", 3),
            ("- [X]  **bold**", 7),
            ("  - [ ] _italic_", 5),
        ] {
            let root = parse_root(task).unwrap();
            let list = &root.children().unwrap()[0];
            let item = &list.children().unwrap()[0];
            let p = &item.children().unwrap()[0];
            assert_eq!(p.position().unwrap().start.column, column, "{task}");
        }
    }

    #[test]
    fn compiler_only_receives_the_required_subtrees_in_order() {
        let text =
            "# Top\n\nPlain text.\n\n[Link](./doc.md)\n\n![Preview](pic.png)\n\n~~~text\ncode\n~~~";
        let result = batch(
            [false, true]
                .map(|analyze| Document {
                    id: analyze.to_string(),
                    text: text.into(),
                    analyze,
                    callout: false,
                })
                .into(),
        )
        .unwrap();
        let values = serde_json::to_value(&result).unwrap();
        assert_eq!(values[0]["root"]["children"].as_array().unwrap().len(), 5);
        assert!(values[0].get("analysis").is_none());
        assert!(values[1].get("root").is_none());
        let plan = &values[1]["analysis"];
        let fragments = plan["fragments"].as_array().unwrap();
        assert_eq!(fragments.len(), 3);
        assert_eq!(fragments[0][0], 5);
        assert_eq!(fragments[0][1]["children"][0]["url"], "./doc.md");
        assert_eq!(fragments[1][0], 8);
        assert_eq!(fragments[2][0], 10);
        assert_eq!(plan["links"][0], 6);
        assert_eq!(plan["embeds"][0], 9);
        assert_eq!(plan["scan"]["events"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn callouts_keep_the_original_tree_for_unsupported_nodes() {
        let docs = [
            "Use [a](book.md) and **b**.\n\n1. Outer\n   - Nested",
            "- A\n  > Quote",
            "![preview](missing.png)",
            "A\n\n# Bad heading",
            "~~deleted~~",
            "",
        ]
        .map(|text| Document {
            id: text.into(),
            text: text.into(),
            analyze: true,
            callout: true,
        });
        let result = batch(docs.into()).unwrap();
        assert!(matches!(result[0], Parsed::Plan { .. }));
        assert!(
            result[1..5]
                .iter()
                .all(|item| matches!(item, Parsed::Tree { .. }))
        );
        assert!(matches!(result[5], Parsed::Plan { .. }));
    }

    #[test]
    fn canonical_links_still_retain_the_checked_link_node() {
        let page = parse("See [Guide](doc.md)", &mut 100, Page::new).unwrap();
        let page = serde_json::to_value(&page).unwrap();
        assert_eq!(page["fragments"].as_array().unwrap().len(), 1);
        assert_eq!(page["fragments"][0][0], page["links"][0]);
        assert_eq!(page["fragments"][0][1]["url"], "doc.md");
        assert_eq!(page["blocks"][0]["text"], "See [Guide](doc.md)");
    }

    #[test]
    fn no_tree_nodes_are_needed_for_plain_sections() {
        let page = parse("# Top\n\n- Hello\n- Bye", &mut 100, Page::new).unwrap();
        let page = serde_json::to_value(&page).unwrap();
        assert_eq!(page["fragments"].as_array().unwrap().len(), 0);
        assert_eq!(page["blocks"][1]["items"][0]["text"][0], "Hello");
    }
}
