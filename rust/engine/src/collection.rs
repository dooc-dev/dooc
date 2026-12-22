//! Select indices in source order. Only rows that pass the field predicates
//! need a Unicode search key, prepared with the host's current Unicode tables.
use crate::{Result, whitespace};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Query {
    Fields { size: usize, columns: Vec<Column> },
    Text { query: String, rows: Vec<String> },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Column {
    Empty {
        expected: bool,
        cells: Vec<bool>,
    },
    Contains {
        expected: String,
        needle: String,
        cells: Vec<Value>,
    },
    Choice {
        choices: Vec<String>,
        exclude: bool,
        cells: Vec<Option<String>>,
    },
    Numeric {
        op: Comparison,
        expected: Option<f64>,
        cells: Vec<Option<f64>>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Comparison {
    Gt,
    Gte,
    Lt,
    Lte,
}

fn filter<T>(
    size: usize,
    selected: &mut Vec<usize>,
    cells: &[T],
    test: impl Fn(&T) -> bool,
) -> Result<()> {
    if cells.len() != size {
        return Err("invalid");
    }
    selected.retain(|&i| test(&cells[i]));
    Ok(())
}

pub(crate) fn select(query: Query) -> Result<Vec<usize>> {
    const MAX_ROWS: usize = 100_000;
    match query {
        Query::Text { query, rows } => {
            if rows.len() > MAX_ROWS {
                return Err("limit");
            }
            let words: Vec<_> = query
                .split(whitespace)
                .filter(|word| !word.is_empty())
                .collect();
            Ok((0..rows.len())
                .filter(|&i| words.iter().all(|word| rows[i].contains(word)))
                .collect())
        }
        Query::Fields { size, columns } => {
            if size > MAX_ROWS || columns.len() > 256 || size * columns.len() > 250_000 {
                return Err("limit");
            }
            let mut selected: Vec<_> = (0..size).collect();
            for column in columns {
                match column {
                    Column::Empty { expected, cells } => {
                        filter(size, &mut selected, &cells, |v| *v == expected)?
                    }
                    Column::Contains {
                        expected,
                        needle,
                        cells,
                    } => {
                        // Text uses compatibility folding. Array members are exact.
                        filter(size, &mut selected, &cells, |v| match v {
                            Value::String(text) => text.contains(&needle),
                            Value::Array(items) => {
                                items.iter().any(|item| item.as_str() == Some(&expected))
                            }
                            _ => false,
                        })?
                    }
                    Column::Choice {
                        choices,
                        exclude,
                        cells,
                    } => filter(size, &mut selected, &cells, |v| {
                        v.as_ref().is_some_and(|s| choices.contains(s) != exclude)
                    })?,
                    Column::Numeric {
                        op,
                        expected,
                        cells,
                    } => filter(size, &mut selected, &cells, |v| {
                        let (Some(left), Some(right)) = (*v, expected) else {
                            return false;
                        };
                        match op {
                            Comparison::Gt => left > right,
                            Comparison::Gte => left >= right,
                            Comparison::Lt => left < right,
                            Comparison::Lte => left <= right,
                        }
                    })?,
                }
            }
            Ok(selected)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(json: &str) -> Result<Vec<usize>> {
        select(serde_json::from_str(json).unwrap())
    }

    #[test]
    fn exact_membership_and_text_keys() {
        assert_eq!(
            run(r#"{"fields":{"size":4,"columns":[
            {"contains":{"expected":"Red","needle":"red","cells":[["Red"],["red"],"red","red"]}},
            {"numeric":{"op":"gte","expected":2,"cells":[2,5,1,3]}}
        ]}}"#),
            Ok(vec![0, 3])
        );
        assert_eq!(
            run(r#"{"text":{"query":"foo　入門","rows":["入門 foo","foo","foo 入門"]}}"#),
            Ok(vec![0, 2])
        );
    }

    #[test]
    fn check_every_column_after_a_predicate_excludes_all_rows() {
        assert_eq!(
            run(r#"{"fields":{"size":1,"columns":[
            {"empty":{"expected":true,"cells":[false]}},
            {"choice":{"choices":["a"],"exclude":true,"cells":[]}}
        ]}}"#),
            Err("invalid")
        );
        assert_eq!(
            run(r#"{"fields":{"size":100001,"columns":[]}}"#),
            Err("limit")
        );
    }
}
