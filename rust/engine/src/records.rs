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
    Decimal(f64),
    Boolean(bool),
    Null,
    Sequence(Vec<Self>),
    Mapping(Record<'a>),
}

pub(crate) struct Record<'a>(Vec<(&'a str, Value<'a>)>);

impl Serialize for Record<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        // Preserve author order instead of sorting mapping keys.
        serializer.collect_map(self.0.iter().map(|(key, value)| (*key, value)))
    }
}

fn field<'a>(line: &'a str, keys: &mut HashSet<&'a str>) -> Option<(&'a str, &'a str)> {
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
    Some((key, tail))
}

fn simple_line(value: &str) -> bool {
    !value.ends_with([' ', ':'])
        && !value.contains(": ")
        && !value.contains(" #")
        && !value.contains('\r')
}

// A digit at the start of a version, timestamp or identifier does not make
// it a number. Defer non-decimal bases, exponents and ambiguous forms.
fn digit_string(value: &str) -> bool {
    value.starts_with(|c: char| c.is_ascii_digit())
        && !value.starts_with("0x")
        && !value.starts_with("0o")
        && (value
            .bytes()
            .any(|b| !matches!(b, b'0'..=b'9' | b'e' | b'E' | b'+' | b'-' | b'.' | b'_'))
            || value.matches('.').count() > 1
            || value
                .as_bytes()
                .windows(2)
                .any(|pair| pair[0].is_ascii_digit() && pair[1] == b'-'))
}

fn scalar(value: &str) -> Option<Value<'_>> {
    if !simple_line(value) {
        return None;
    }
    Some(match value {
        "true" | "True" | "TRUE" => Value::Boolean(true),
        "false" | "False" | "FALSE" => Value::Boolean(false),
        "null" | "Null" | "NULL" => Value::Null,
        "[]" => Value::Sequence(Vec::new()),
        _ if value.starts_with(char::is_alphabetic) || digit_string(value) => Value::Plain(value),
        _ => {
            let digits = value.strip_prefix('-').unwrap_or(value);
            let (whole, fraction) = digits
                .split_once('.')
                .map_or((digits, None), |(w, f)| (w, Some(f)));
            if whole.is_empty()
                || (whole.len() > 1 && whole.starts_with('0'))
                || !whole.bytes().all(|b| b.is_ascii_digit())
            {
                return None;
            }
            if let Some(fraction) = fraction {
                if fraction.is_empty() || !fraction.bytes().all(|b| b.is_ascii_digit()) {
                    return None;
                }
                let number = value.parse::<f64>().ok()?;
                if !number.is_finite() || number.abs() >= (1u64 << 53) as f64 {
                    return None;
                }
                if number == 0.0 {
                    Value::Integer(0)
                } else {
                    Value::Decimal(number)
                }
            } else {
                let number = value.parse::<i64>().ok()?;
                if number.unsigned_abs() >= 1 << 53 {
                    return None;
                }
                Value::Integer(number)
            }
        }
    })
}

fn nested<'a>(lines: &mut std::iter::Peekable<impl Iterator<Item = &'a str>>) -> Option<Value<'a>> {
    if lines.peek()?.starts_with("  - ") {
        let mut items = Vec::new();
        while let Some(line) = lines.next_if(|line| line.starts_with("  - ")) {
            items.push(scalar(&line[4..])?);
        }
        return Some(Value::Sequence(items));
    }
    let mut keys = HashSet::new();
    let mut fields = Vec::new();
    while let Some(line) = lines.next_if(|line| line.starts_with("  ")) {
        let (key, value) = field(&line[2..], &mut keys)?;
        fields.push((key, scalar(value.strip_prefix(' ')?)?));
    }
    (!fields.is_empty()).then_some(Value::Mapping(Record(fields)))
}

fn plain<'a>(
    text: &'a str,
    lines: &mut std::iter::Peekable<impl Iterator<Item = &'a str>>,
) -> Option<Value<'a>> {
    let first = scalar(text)?;
    if !matches!(first, Value::Plain(_)) || !lines.peek().is_some_and(|line| line.starts_with("  "))
    {
        return Some(first);
    }
    let mut joined = text.to_owned();
    while let Some(line) = lines.next_if(|line| line.starts_with("  ")) {
        let part = &line[2..];
        if !part.starts_with(char::is_alphanumeric) || !simple_line(part) {
            return None;
        }
        joined.push(' ');
        joined.push_str(part);
    }
    Some(Value::Literal(joined))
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
        let (key, tail) = field(line, &mut keys)?;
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
            "" => nested(&mut lines)?,
            _ => plain(tail.strip_prefix(' ')?, &mut lines)?,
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
            "a: 1.5e10",
            "a: 9007199254740992.0",
            "a:\n  nested:\n    key: value",
            "a:\n  key: value\n  key: duplicate",
            "a: first\n  second # hidden",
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

    #[test]
    fn preserves_wrapped_strings_and_nested_run_metadata() {
        let source = "date: 2026-12-08\nversion: 1.2.3\nmean: 10.25\nmore: []\nrun:\n  host: linux\n  flag: true\n  samples: 5\ntext: First\n  second\n  third\n";
        assert_eq!(
            serde_json::to_string(&decode(source)).unwrap(),
            r#"{"date":"2026-12-08","version":"1.2.3","mean":10.25,"more":[],"run":{"host":"linux","flag":true,"samples":5},"text":"First second third"}"#
        );
    }
}
