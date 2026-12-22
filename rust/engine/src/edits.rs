//! Assemble non-overlapping replacements without reinterpreting URLs or accessing files.
use crate::{Result, coordinates::Index};
use serde::Deserialize;
use std::cmp::Reverse;

#[derive(Deserialize)]
pub(crate) struct Replacements {
    source: String,
    changes: Vec<Edit>,
}

#[derive(Deserialize)]
struct Edit {
    from: usize,
    to: usize,
    text: String,
}

pub(crate) fn apply(request: Replacements) -> Result<[String; 1]> {
    let Replacements {
        source,
        mut changes,
    } = request;
    if changes.len() > 100_000 || source.len() > 4 << 20 {
        return Err("limit");
    }
    let index = Index::new(&source);
    // A stable descending sort followed by reverse iteration preserves the
    // host's order for multiple insertions at the same cursor.
    changes.sort_by_key(|edit| Reverse(edit.from));
    let mut cursor = 0;
    let mut result = String::with_capacity(source.len());
    for edit in changes.into_iter().rev() {
        let from = index.point_at_utf16(&source, edit.from)?.byte;
        let to = index.point_at_utf16(&source, edit.to)?.byte;
        if from < cursor || from > to {
            return Err("position");
        }
        result.push_str(&source[cursor..from]);
        result.push_str(&edit.text);
        cursor = to;
    }
    result.push_str(&source[cursor..]);
    Ok([result])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rewrite(changes: Vec<Edit>) -> Result<[String; 1]> {
        apply(Replacements {
            source: "a🚀\r\n本文".into(),
            changes,
        })
    }
    fn edit(from: usize, to: usize, text: &str) -> Edit {
        Edit {
            from,
            to,
            text: text.into(),
        }
    }

    #[test]
    fn edits_use_the_unmodified_utf16_snapshot() {
        assert_eq!(
            rewrite(vec![edit(5, 7, "日"), edit(0, 1, "AA"), edit(7, 7, "!")]).unwrap(),
            ["AA🚀\r\n日!"]
        );
        assert_eq!(
            rewrite(vec![edit(0, 0, "b"), edit(0, 0, "c")]).unwrap(),
            ["cba🚀\r\n本文"]
        );
        assert_eq!(rewrite(vec![edit(1, 2, "")]), Err("position"));
        assert_eq!(
            rewrite(vec![edit(0, 3, ""), edit(1, 4, "")]),
            Err("position")
        );
        assert_eq!(rewrite(vec![edit(5, 4, "")]), Err("position"));
    }
}
