//! GFM suppresses literal autolinks in labels. When a label is unresolved,
//! remark discovers those URLs in a later text transform, without source spans.
use markdown::mdast::Node;

// Shortcut and collapsed references keep the label's Markdown spelling
// even when children are rendered as formatted text or image alt text.
pub(crate) fn shortcut(raw: &str) -> Option<String> {
    let raw = raw.strip_prefix('!').unwrap_or(raw).strip_prefix('[')?;
    Some(
        raw.strip_suffix("[]")
            .unwrap_or(raw)
            .strip_suffix(']')?
            .to_owned(),
    )
}

pub(crate) fn identifier(value: &mut String, label: Option<&str>) {
    if let Some(s) = label
        && s.contains([' ', '\t', '\r', '\n'])
    {
        *value = s
            .split([' ', '\t', '\r', '\n'])
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase()
            .to_uppercase()
            .to_lowercase();
    }
}

pub(crate) fn in_link(children: &mut Vec<Node>) {
    for child in children.iter_mut() {
        if let Node::Link(link) = child
            && let [Node::Text(label)] = link.children.as_slice()
            && label.position == link.position
        {
            // Bracketed autolinks have wider spans than their text.
            *child = link.children.pop().unwrap();
            if let Node::Text(text) = child
                && text.value.contains('\\')
            {
                let mut chars = text.value.chars().peekable();
                let mut value = String::with_capacity(text.value.len());
                while let Some(ch) = chars.next() {
                    if ch == '\\' && chars.peek().is_some_and(char::is_ascii_punctuation) {
                        value.push(chars.next().unwrap());
                    } else {
                        value.push(ch);
                    }
                }
                text.value = value;
            }
        }
    }
    children.dedup_by(|next, prev| {
        if let (Node::Text(next), Node::Text(prev)) = (next, prev) {
            prev.value.push_str(&next.value);
            if let (Some(start), Some(end)) = (&mut prev.position, &next.position) {
                start.end = end.end.clone();
            }
            return true;
        }
        false
    });
}

fn brackets(raw: &str, mut depth: usize) -> usize {
    let mut chars = raw.chars();
    while let Some(ch) = chars.next() {
        match ch {
            '\\' => {
                chars.next();
            }
            '[' => depth += 1,
            ']' => depth = depth.saturating_sub(1),
            _ => {}
        }
    }
    depth
}

pub(crate) fn unresolved(children: &mut Vec<Node>, text: &str, mut depth: usize, nesting: usize) {
    if nesting > 100 {
        return;
    }
    let mut clear_next = false;
    for i in 0..children.len() {
        let (before, rest) = children.split_at_mut(i);
        let (node, after) = rest.split_first_mut().unwrap();
        let clear = std::mem::take(&mut clear_next);
        match node {
            Node::Text(t) => {
                if let Some(span) = &t.position {
                    depth = brackets(&text[span.start.offset..span.end.offset], depth);
                }
                if clear {
                    t.position = None;
                }
            }
            Node::Link(link) if depth > 0 => {
                let [Node::Text(label)] = link.children.as_mut_slice() else {
                    continue;
                };
                if link.position != label.position {
                    continue;
                }
                if let Some(Node::Text(t)) = before.last_mut() {
                    t.position = None;
                }
                label.position = None;
                link.position = None;
                clear_next = true;
                if !link.url.starts_with("mailto:")
                    && let Some(Node::Text(t)) = after.first_mut()
                {
                    let tail = t.value.split([' ', '\t', '\r', '\n']).next().unwrap_or("");
                    let extra = tail.trim_end_matches(|c| "!\"&'),.:;<>?]}".contains(c));
                    if !extra.is_empty() {
                        link.url.push_str(extra);
                        label.value.push_str(extra);
                        t.value.drain(..extra.len());
                    }
                }
            }
            Node::Strong(_) | Node::Emphasis(_) | Node::Delete(_) => {
                if let Some(nested) = node.children_mut() {
                    unresolved(nested, text, depth, nesting + 1);
                }
            }
            _ => {}
        }
    }
    children.retain(
        |node| !matches!(node, Node::Text(t) if t.value.is_empty() && t.position.is_none()),
    );
}
