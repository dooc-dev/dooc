//! The block model stores canonical Markdown for phrasing content. Handle
//! single-line spans with unambiguous separators here. Leave URL rewriting,
//! escapes and delimiter conflicts to the same host printer used for edits.
use markdown::mdast::Node;

fn plain(value: &str) -> bool {
    // Reserve punctuation that may need a character reference, an escape
    // or a GFM autolink boundary. Inline code has different rules.
    !value.contains([
        '\r', '\n', '\t', '\\', '*', '_', '~', '`', '[', ']', '<', '&', '@',
    ]) && !value.contains("w.")
        && !value.contains("W.")
        && !value.contains(":/")
}

fn starts_block(value: &str) -> bool {
    if value.starts_with([' ', '#', '>', '=', '|', ':', '-', '+']) {
        return true;
    }
    let rest = value.trim_start_matches(|c: char| c.is_ascii_digit());
    rest.len() < value.len() && rest.starts_with(['.', ')'])
}

fn separated(neighbor: Option<&Node>, before: bool) -> bool {
    let Some(neighbor) = neighbor else {
        return true;
    };
    let Node::Text(text) = neighbor else {
        return false;
    };
    let mut chars = text.value.chars();
    let edge = if before {
        chars.next_back()
    } else {
        chars.next()
    };
    edge.is_some_and(|ch| ch == ' ' || ch.is_ascii_punctuation())
}

pub(crate) fn print(nodes: &[Node]) -> Option<String> {
    let mut output = String::new();
    for (index, node) in nodes.iter().enumerate() {
        match node {
            Node::Text(text) => {
                let value = text.value.as_str();
                if !plain(value)
                    || (index == 0 && starts_block(value))
                    || (index + 1 == nodes.len() && value.ends_with(' '))
                {
                    return None;
                }
                output.push_str(value);
            }
            Node::InlineCode(code) => {
                let value = code.value.as_str();
                if value.contains(['`', '\n', '\r'])
                    || matches!(nodes.get(index + 1), Some(Node::InlineCode(_)))
                {
                    return None;
                }
                let pad = value.starts_with(' ')
                    && value.ends_with(' ')
                    && !value.trim_matches(' ').is_empty();
                let left = if pad { "` " } else { "`" };
                let right = if pad { " `" } else { "`" };
                output.push_str(left);
                output.push_str(value);
                output.push_str(right);
            }
            Node::Strong(_) | Node::Emphasis(_) => {
                let [Node::Text(text)] = node.children()?.as_slice() else {
                    return None;
                };
                if !plain(&text.value)
                    || !text.value.starts_with(char::is_alphanumeric)
                    || !text.value.ends_with(char::is_alphanumeric)
                    || !separated(nodes[..index].last(), true)
                    || !separated(nodes.get(index + 1), false)
                {
                    return None;
                }
                let marker = if matches!(node, Node::Strong(_)) {
                    "**"
                } else {
                    "*"
                };
                output.push_str(marker);
                output.push_str(&text.value);
                output.push_str(marker);
            }
            _ => return None,
        }
    }
    Some(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markdown::parse_root;

    fn paragraph(markdown: &str) -> Option<String> {
        let root = parse_root(markdown).unwrap();
        print(root.children()?.first()?.children()?)
    }

    #[test]
    fn prints_unambiguous_spans_with_canonical_delimiters() {
        assert_eq!(
            paragraph("Use __emphasis__ and `foo_bar`. 🚀").as_deref(),
            Some("Use **emphasis** and `foo_bar`. 🚀")
        );
        assert_eq!(paragraph("`  code  `").as_deref(), Some("`  code  `"));
        assert_eq!(paragraph("`    `").as_deref(), Some("`    `"));
    }

    #[test]
    fn defers_ambiguous_text_and_links_to_the_host() {
        for source in [
            r"\# text",
            r"1\. item",
            "[doc](./page.md)",
            "***nested***",
            "a\nb",
            "space **!**",
        ] {
            assert_eq!(paragraph(source), None);
        }
    }
}
