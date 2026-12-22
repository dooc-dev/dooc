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
    if rest.len() == value.len() {
        return false;
    }
    rest.starts_with(')')
        || (rest.starts_with('.') && !rest[1..].starts_with(|c: char| c.is_ascii_digit()))
}

// Preserve already canonical destinations. Any decoding, resolution of dot
// components, title, special character or autolink still needs the printer.
fn simple_destination(url: &str) -> bool {
    let path = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
        .unwrap_or(url);
    let allowed = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.');
    let path = if let Some((base, fragment)) = path.split_once('#') {
        if fragment.is_empty() || !fragment.bytes().all(allowed) {
            return false;
        }
        base
    } else {
        path
    };
    path.split('/')
        .all(|part| !matches!(part, "" | "." | "..") && part.bytes().all(allowed))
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
            Node::Link(link) => {
                let [Node::Text(label)] = link.children.as_slice() else {
                    return None;
                };
                if link.title.is_some()
                    || output.ends_with('!')
                    || !plain(&label.value)
                    || !simple_destination(&link.url)
                {
                    return None;
                }
                output.push('[');
                output.push_str(&label.value);
                output.push_str("](");
                output.push_str(&link.url);
                output.push(')');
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
    fn prints_plain_labels_and_unambiguous_destinations() {
        for source in [
            "Read [Guide](docs/book.md#new-section).",
            "A [term](terms/name.termth) and [diagram](example.svg).",
            "[Site](https://example.org/docs/start)",
            "0.0.53",
        ] {
            assert_eq!(paragraph(source).as_deref(), Some(source));
        }
    }

    #[test]
    fn defers_ambiguous_text_and_links_to_the_host() {
        for source in [
            r"\# text",
            r"1\. item",
            "[doc](./page.md)",
            "[doc](page.md#)",
            "[doc](page%20name.md)",
            "[doc](page.md 'title')",
            "[*emphasis*](page.md)",
            r"before\![doc](page.md)",
            "[](name.termth)",
            "<https://example.org/book>",
            "***nested***",
            "a\nb",
            "space **!**",
        ] {
            assert_eq!(paragraph(source), None);
        }
    }
}
