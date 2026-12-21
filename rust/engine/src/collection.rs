//! Evaluate conjunctive record predicates over projected values. The host
//! retains date parsing, scalar string conversion and locale-aware ordering.
use crate::{Result, whitespace};
use serde::Deserialize;
use serde_json::Value;
use unicode_normalization::UnicodeNormalization;

#[derive(Deserialize)]
pub(crate) struct Query {
    query: String,
    filters: Vec<Filter>,
    rows: Vec<Row>,
}

#[derive(Deserialize)]
struct Row {
    text: Option<String>,
    cells: Vec<Value>,
}

#[derive(Deserialize)]
struct Filter {
    op: String,
    expected: String,
    number: Option<f64>,
}

fn folded(text: &str) -> String {
    if text.is_ascii() {
        return text.to_ascii_lowercase();
    }
    text.nfkc().collect::<String>().to_lowercase()
}

impl Filter {
    fn test(&self, cell: &Value, needle: &str) -> bool {
        let exact = &self.expected;
        match self.op.as_str() {
            "empty" => {
                let empty = cell.is_null()
                    || cell.as_str() == Some("")
                    || cell.as_array().is_some_and(Vec::is_empty);
                empty == (exact == "true")
            }
            "contains" => match cell {
                Value::String(text) => folded(text).contains(needle),
                Value::Array(items) => items.iter().any(|item| item.as_str() == Some(exact)),
                _ => false,
            },
            "eq" | "ne" => cell
                .as_str()
                .is_some_and(|s| (s == exact) == (self.op == "eq")),
            "in" => cell.as_str().is_some_and(|s| {
                exact
                    .split(',')
                    .any(|item| s == item.trim_matches(whitespace))
            }),
            op => {
                let (Some(left), Some(right)) = (cell.as_f64(), self.number) else {
                    return false;
                };
                match op {
                    "gt" => left > right,
                    "gte" => left >= right,
                    "lt" => left < right,
                    "lte" => left <= right,
                    _ => false,
                }
            }
        }
    }
}

pub(crate) fn select(query: Query) -> Result<Vec<usize>> {
    if query.rows.len() > 100_000 || query.filters.len() > 256 {
        return Err("limit");
    }
    let search = folded(&query.query);
    let words: Vec<_> = search.split(whitespace).filter(|t| !t.is_empty()).collect();
    let filters: Vec<_> = query
        .filters
        .iter()
        .map(|f| (f, folded(&f.expected)))
        .collect();
    let mut selected = Vec::new();
    for (i, row) in query.rows.iter().enumerate() {
        if row.cells.len() != filters.len() {
            return Err("invalid");
        }
        if !words.is_empty() {
            let text = folded(row.text.as_deref().ok_or("invalid")?);
            if !words.iter().all(|word| text.contains(word)) {
                continue;
            }
        }
        if filters
            .iter()
            .zip(&row.cells)
            .all(|((filter, needle), cell)| filter.test(cell, needle))
        {
            selected.push(i);
        }
    }
    Ok(selected)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compatibility_search_and_typed_predicates() {
        let query = serde_json::from_str(
            r#"{
          "query":"foo 入門",
          "filters":[{"op":"contains","expected":"red"},{"op":"gte","expected":"2","number":2}],
          "rows":[{"text":"入門 ＦＯＯ","cells":[["red"],2]},{"text":"foo 入門","cells":["Red",1]}]
        }"#,
        )
        .unwrap();
        assert_eq!(select(query), Ok(vec![0]));
    }
}
