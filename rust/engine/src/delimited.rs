use crate::Result;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub(crate) struct Table {
    text: String,
    separator: char,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum Rows {
    Valid(Vec<Vec<String>>),
    Invalid(&'static str),
}

pub(crate) fn parse(table: Table) -> Result<Rows> {
    if !matches!(table.separator, ',' | '\t') {
        return Err("invalid");
    }
    let text = table.text.strip_prefix('\u{feff}').unwrap_or(&table.text);
    let mut chars = text.chars().peekable();
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut closed = false;
    let mut cells = 0;
    while let Some(mut c) = chars.next() {
        if c == '\r' {
            chars.next_if_eq(&'\n');
            c = '\n';
        }
        if quoted {
            if c != '"' || chars.next_if_eq(&'"').is_some() {
                cell.push(c);
            } else {
                quoted = false;
                closed = true;
            }
        } else if c == '"' && cell.is_empty() && !closed {
            quoted = true;
        } else if c == table.separator || c == '\n' {
            if c == '\n' && cell.is_empty() && !closed && row.is_empty() {
                continue;
            }
            cells += 1;
            if cells > 1_000_000 {
                return Err("limit");
            }
            row.push(std::mem::take(&mut cell));
            closed = false;
            if c == '\n' {
                rows.push(std::mem::take(&mut row));
            }
        } else if c == '"' || closed {
            return Ok(Rows::Invalid("Unexpected text after a quoted field"));
        } else {
            cell.push(c);
        }
    }
    if quoted {
        return Ok(Rows::Invalid("Unclosed quoted field"));
    }
    if !row.is_empty() || !cell.is_empty() || closed {
        row.push(cell);
        rows.push(row);
    }
    if rows.is_empty() || rows.iter().any(|row| row.len() != rows[0].len()) {
        return Ok(Rows::Invalid("Expected equally sized rows"));
    }
    Ok(Rows::Valid(rows))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn quoted_newlines_and_blanks() {
        let table = Table {
            text: "\u{feff}a,b\r\n\n\"c\rd\",\"\"".into(),
            separator: ',',
        };
        let Rows::Valid(rows) = parse(table).unwrap() else {
            panic!()
        };
        assert_eq!(rows, [["a", "b"], ["c\nd", ""]]);
    }
}
