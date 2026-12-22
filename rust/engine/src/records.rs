//! A deliberately narrow read-only decoder for repeated YAML records.
//! A null row sends the original source to the host's document parser.
//! No approximated values, schema decisions or edits cross this boundary.
use crate::Result;
use serde::{Serialize, Serializer};
use std::collections::HashSet;

#[derive(Serialize)]
#[serde(untagged)]
enum Value<'a> {
    Plain(&'a str),
    Literal(String),
    Integer(i64),
    Boolean(bool),
    Null,
    Sequence(Vec<Self>),
}

pub(crate) struct Record<'a>(Vec<(&'a str, Value<'a>)>);

impl Serialize for Record<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        // Preserve author order instead of sorting mapping keys.
        serializer.collect_map(self.0.iter().map(|(key, value)| (*key, value)))
    }
}

fn scalar(value: &str) -> Option<Value<'_>> {
    if value.ends_with([' ', ':']) || value.contains(": ") || value.contains(" #") {
        return None;
    }
    Some(match value {
        "true" | "True" | "TRUE" => Value::Boolean(true),
        "false" | "False" | "FALSE" => Value::Boolean(false),
        "null" | "Null" | "NULL" => Value::Null,
        _ if value.starts_with(char::is_alphabetic) => Value::Plain(value),
        _ => {
            let digits = value.strip_prefix('-').unwrap_or(value);
            if (digits.len() > 1 && digits.starts_with('0'))
                || !digits.bytes().all(|b| b.is_ascii_digit())
            {
                return None;
            }
            let number = value.parse::<i64>().ok()?;
            if number.unsigned_abs() >= 1 << 53 {
                return None;
            }
            Value::Integer(number)
        }
    })
}

fn decode(source: &str) -> Option<Record<'_>> {
    if source.is_empty()
        || source.len() > 256 << 10
        || source.ends_with('\r')
        || source.bytes().filter(|&byte| byte == b'\n').count() > 8192
        || source.chars().any(|ch| {
            matches!(ch, '\u{feff}' | '\u{2028}' | '\u{2029}')
                || (ch.is_control() && !matches!(ch, '\n' | '\r'))
        })
    {
        return None;
    }
    let lines = source
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line));
    let mut lines = lines.peekable();
    let mut keys = HashSet::new();
    let mut fields = Vec::new();

    while let Some(line) = lines.next() {
        if line.is_empty() {
            continue;
        }
        let (key, tail) = line.split_once(':')?;
        if key.len() > 128
            || !key.starts_with(|ch: char| ch.is_ascii_alphabetic() || ch == '_')
            || !key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            || matches!(
                key.to_ascii_lowercase().as_str(),
                "true" | "false" | "null" | "__proto__" | "constructor" | "prototype"
            )
            || !keys.insert(key)
        {
            return None;
        }
        let value = match tail {
            " |" | " |-" => {
                let mut parts = Vec::new();
                while let Some(&next) = lines.peek() {
                    if next.is_empty() && !parts.is_empty() {
                        parts.push("");
                    } else if let Some(part) = next.strip_prefix("  ") {
                        if part.contains('\r')
                            || part.trim().is_empty()
                            || (parts.is_empty() && part.starts_with(' '))
                        {
                            return None;
                        }
                        parts.push(part);
                    } else {
                        break;
                    }
                    lines.next();
                }
                while parts.last() == Some(&"") {
                    parts.pop();
                }
                if parts.is_empty() {
                    return None;
                }
                let mut text = parts.join("\n");
                if tail == " |" {
                    text.push('\n');
                }
                Value::Literal(text)
            }
            "" => {
                let mut items = Vec::new();
                while let Some(line) = lines.next_if(|line| line.starts_with("  - ")) {
                    let value = &line[4..];
                    if value.contains('\r') {
                        return None;
                    }
                    items.push(scalar(value)?);
                }
                if items.is_empty() {
                    return None;
                }
                Value::Sequence(items)
            }
            _ if !tail.contains('\r') => scalar(tail.strip_prefix(' ')?)?,
            _ => return None,
        };
        fields.push((key, value));
    }
    (!fields.is_empty()).then_some(Record(fields))
}

pub(crate) fn batch(sources: &[String]) -> Result<Vec<Option<Record<'_>>>> {
    if sources.len() > 128 || sources.iter().map(String::len).sum::<usize>() > 4 << 20 {
        return Err("limit");
    }
    Ok(sources.iter().map(|text| decode(text)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_key_order_indentation_and_scalar_types() {
        let source = "title: 日本語\r\nactive: True\r\nrank: -2\r\nnote: |\r\n  first\r\n    nested\r\n\r\n  last\r\ntags:\r\n  - One\r\n  - null\r\n";
        let encoded = serde_json::to_string(&decode(source)).unwrap();
        assert_eq!(
            encoded,
            r#"{"title":"日本語","active":true,"rank":-2,"note":"first\n  nested\n\nlast\n","tags":["One",null]}"#
        );
    }

    #[test]
    fn defers_unknown_or_ambiguous_syntax_without_losing_the_rest_of_a_batch() {
        let sources = [
            "a: &name x",
            "a: *name",
            "a: abc # note",
            "a: 1.5",
            "a: 9007199254740992",
            "a: 0x10",
            "a: hi\na: again",
            "a: {}",
            "null: text",
            "b: >\n  two\n  lines",
            "a: foo\rnext",
            "a: !tag value",
            "a: 'quoted'",
            "a: last",
        ]
        .map(str::to_owned);
        let rows = batch(&sources).unwrap();
        assert_eq!(rows.len(), sources.len());
        assert!(rows[..rows.len() - 1].iter().all(Option::is_none));
        assert!(rows.last().unwrap().is_some());
    }
}
