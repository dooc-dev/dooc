//! Schema DSL for the diagram reader. The editor supplies comment-masked
//! source, preserving line numbers. Keep declaration and validation passes
//! separate so incomplete drawings have deterministic diagnostics.
use crate::{Diagnostic, Result, whitespace};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Serialize)]
struct Field<'a> {
    name: &'a str,
    kind: &'static str,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    scalar: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    targets: Vec<&'a str>,
    #[serde(skip)]
    line: usize,
}

#[derive(Default, Serialize)]
struct Table<'a> {
    name: &'a str,
    fields: Vec<Field<'a>>,
    notes: Vec<&'a str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pk: Vec<&'a str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    unique: Vec<Vec<&'a str>>,
    #[serde(skip)]
    line: usize,
    #[serde(skip)]
    names: HashSet<&'a str>,
}

#[derive(Default, Serialize)]
struct Group<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<&'a str>,
    tables: Vec<&'a str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Edge<'a> {
    from: &'a str,
    field_index: usize,
    field: &'a str,
    to: &'a str,
    list: bool,
}

#[derive(Serialize, Default)]
struct Model<'a> {
    groups: Vec<Group<'a>>,
    tables: Vec<Table<'a>>,
    edges: Vec<Edge<'a>>,
}

#[derive(Serialize, Default)]
pub(crate) struct Schema<'a> {
    model: Model<'a>,
    errors: Vec<Diagnostic>,
}

type Parsed<T> = std::result::Result<T, String>;
const IDENT: &str = "must contain only alphanumerics and _ (starting with a letter or _)";
const TYPES: &str = r#"pk / fk(<table>) / fk[](<table>) / enum("a"|"b") / string / number / bool / json / timestamp"#;

fn trim(s: &str) -> &str {
    s.trim_matches(whitespace)
}

fn ident(s: &str) -> bool {
    s.as_bytes()
        .first()
        .is_some_and(|c| c.is_ascii_alphabetic() || *c == b'_')
        && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}

fn call<'a>(body: &'a str, name: &str) -> Option<&'a str> {
    body.strip_prefix(name)?
        .strip_prefix('(')?
        .strip_suffix(')')
        .filter(|s| !s.contains(['\r', '\u{2028}', '\u{2029}']))
}

fn tokens(s: &str, separator: char) -> Vec<&str> {
    s.split(separator)
        .map(trim)
        .filter(|t| !t.is_empty())
        .collect()
}

fn quoted_union(mut text: &str) -> bool {
    loop {
        let Some((_, tail)) = text.strip_prefix('"').and_then(|t| t.split_once('"')) else {
            return false;
        };
        if tail.is_empty() {
            return true;
        }
        let Some(rest) = trim(tail).strip_prefix('|') else {
            return false;
        };
        text = trim(rest);
    }
}

fn enumeration(name: &str, value: &str, body: &str) -> Parsed<String> {
    let empty = || format!(r#""{name}: {value}" has no values — write it as enum("a"|"b")"#);
    let labels = tokens(body, '|');
    if labels.is_empty() {
        return Err(empty());
    }
    let mut seen = HashSet::new();
    for &token in &labels {
        let content = if let Some(s) = token
            .strip_prefix('"')
            .and_then(|s| s.strip_suffix('"'))
            .filter(|s| !s.contains('"'))
        {
            s
        } else if !token.contains(['"', ')']) && !token.contains(whitespace) {
            token
        } else {
            return Err(format!(
                r#""{name}" value "{token}" must be a "..."-quoted string or a bare token (no |, ) or whitespace)"#
            ));
        };
        if content.is_empty() {
            return Err(empty());
        }
        if !seen.insert(content) {
            return Err(format!("\"{name}\" has duplicate value \"{token}\""));
        }
    }
    Ok(labels.join("|"))
}

fn field<'a>(name: &'a str, value: &'a str, line: usize) -> Parsed<Field<'a>> {
    let mut field = Field {
        name,
        line,
        kind: "scalar",
        scalar: None,
        targets: Vec::new(),
    };
    if value == "pk" {
        field.kind = "pk";
    } else if let Some(inner) = call(value, "fk").or_else(|| call(value, "fk[]")) {
        field.kind = if value.starts_with("fk[]") {
            "fkList"
        } else {
            "fk"
        };
        field.targets = tokens(inner, '|');
        if field.targets.is_empty() {
            return Err(format!(
                "\"{name}: {value}\" has an empty reference target — write it as fk(<table>)"
            ));
        }
        let bad: Vec<_> = field
            .targets
            .iter()
            .copied()
            .filter(|t| !ident(t))
            .collect();
        if !bad.is_empty() {
            return Err(format!(
                "\"{name}\" references \"{}\", which is an invalid table name",
                bad.join(", ")
            ));
        }
    } else if matches!(value, "fk" | "fk[]") {
        return Err(format!(
            "\"{name}: {value}\" requires a reference target — write it as fk(<table>) / fk[](<table>)"
        ));
    } else if let Some(inner) = call(value, "enum").or_else(|| quoted_union(value).then_some(value))
    {
        field.scalar = Some(enumeration(name, value, inner)?);
    } else if value == "enum" {
        return Err(format!(
            r#""{name}: {value}" requires values — write it as enum("a"|"b")"#
        ));
    } else if matches!(value, "string" | "number" | "bool" | "json" | "timestamp") {
        field.scalar = Some(value.into());
    } else {
        return Err(format!(
            "unknown type \"{value}\" (\"{name}\") — allowed: {TYPES}"
        ));
    }
    Ok(field)
}

fn columns<'a>(
    body: &'a str,
    enclosing: Option<&'a str>,
    primary: bool,
) -> Parsed<(&'a str, Vec<&'a str>)> {
    let tokens = tokens(body, ',');
    if primary && tokens.len() < 2 {
        return Err(format!(
            r#"composite key requires at least 2 columns (use "<field>: pk" for a single column) — "pk({body})""#
        ));
    }
    if tokens.is_empty() {
        return Err(r#"unique(...) requires at least 1 column (e.g. "unique(<field>)")"#.into());
    }
    let mut wrong = Vec::new();
    let mut invalid = Vec::new();
    let mut foreign = Vec::new();
    let mut fields = Vec::new();
    let mut owner = enclosing;
    for token in tokens {
        let (table, name) = match token.split_once('.').filter(|_| !primary) {
            Some((t, n)) => (Some(trim(t)), trim(n)),
            None => (None, token),
        };
        if enclosing.is_none() && table.is_none()
            || enclosing.is_some() && table.is_some() && table != enclosing
        {
            wrong.push(token);
        }
        if !ident(name) || table.is_some_and(|t| !ident(t)) {
            invalid.push(token);
        }
        owner = owner.or(table);
        if table.is_some() && table != owner {
            foreign.push(token);
        }
        fields.push(name);
    }
    if !wrong.is_empty() {
        let names = wrong.join(", ");
        return Err(match enclosing {
            Some(table) => format!(
                "\"{names}\" has a qualifier prefix that does not match the enclosing table \"{table}\""
            ),
            None => format!(
                r#""{names}" must be written as "<table>.<field>" outside a table (qualified form required)"#
            ),
        });
    }
    let key = if primary { "pk" } else { "unique" };
    if !invalid.is_empty() {
        return Err(format!(
            "{key}(...) field name \"{}\" {IDENT}",
            invalid.join(", ")
        ));
    }
    let mut seen = HashSet::new();
    for name in &fields {
        if !seen.insert(*name) {
            return Err(format!("{key}(...) has duplicate field \"{name}\""));
        }
    }
    let owner = owner.unwrap();
    if !foreign.is_empty() {
        return Err(format!(
            "unique(...) can only list columns of a single table (\"{owner}\" and \"{}\" are mixed)",
            foreign.join(", ")
        ));
    }
    Ok((owner, fields))
}

struct Constraint<'a> {
    line: usize,
    fields: Vec<&'a str>,
}

#[derive(Default)]
struct Parser<'a> {
    model: Model<'a>,
    by_name: HashMap<&'a str, usize>,
    primary: Vec<(usize, Constraint<'a>)>,
    primary_seen: HashSet<usize>,
    unique: Vec<(&'a str, Vec<Constraint<'a>>)>,
    unique_index: HashMap<&'a str, usize>,
    current: Option<usize>,
    skipping: bool,
}

impl<'a> Parser<'a> {
    fn unique(&mut self, line: usize, body: &'a str, table: Option<&'a str>) -> Parsed<()> {
        let (owner, fields) = columns(body, table, false)?;
        let idx = *self.unique_index.entry(owner).or_insert_with(|| {
            self.unique.push((owner, Vec::new()));
            self.unique.len() - 1
        });
        self.unique[idx].1.push(Constraint { line, fields });
        Ok(())
    }

    fn read(&mut self, line: usize, raw: &'a str) -> Parsed<()> {
        let body = trim(raw);
        if body.is_empty() {
            return Ok(());
        }
        if body.starts_with("```") {
            return Err("``` is not allowed (write the table DSL directly inside schemath)".into());
        }
        if !raw.starts_with(whitespace) {
            self.skipping = false;
            if let Some(heading) = body.strip_prefix("###") {
                let label = trim(heading);
                self.model.groups.push(Group {
                    label: (!label.is_empty()).then_some(label),
                    tables: Vec::new(),
                });
                self.current = None;
                return Ok(());
            }
            if let Some(inner) = call(body, "unique") {
                return self.unique(line, inner, None);
            }
            self.current = None;
            self.skipping = true;
            let Some(decl) = body.strip_suffix(':').filter(|s| !s.contains(':')) else {
                return Err(format!(
                    "a table declaration (`<name>:`) or group heading (`###`) is required (\"{body}\") — fields must be indented"
                ));
            };
            let name = trim(decl);
            if !ident(name) {
                return Err(format!("table name \"{name}\" {IDENT}"));
            }
            if self.by_name.contains_key(name) {
                return Err(format!("table \"{name}\" is declared twice"));
            }
            let index = self.model.tables.len();
            self.current = Some(index);
            self.skipping = false;
            self.by_name.insert(name, index);
            self.model.tables.push(Table {
                name,
                line,
                ..Table::default()
            });
            if self.model.groups.is_empty() {
                self.model.groups.push(Group::default());
            }
            self.model.groups.last_mut().unwrap().tables.push(name);
            return Ok(());
        }
        if self.skipping {
            return Ok(());
        }
        let Some(index) = self.current else {
            return Err(format!("content before any table declaration (\"{body}\")"));
        };
        let table = &mut self.model.tables[index];
        let owner = table.name;
        if let Some((name, value)) = body.split_once(':') {
            let name = trim(name);
            if !ident(name) {
                return Err(format!("field name \"{name}\" {IDENT}"));
            }
            if table.names.contains(name) {
                return Err(format!("table \"{owner}\" declares field \"{name}\" twice"));
            }
            table.fields.push(field(name, trim(value), line)?);
            table.names.insert(name);
        } else if let Some(inner) = call(body, "pk") {
            let (_, fields) = columns(inner, Some(owner), true)?;
            if !self.primary_seen.insert(index) {
                return Err(format!("table \"{owner}\" declares pk(...) twice"));
            }
            self.primary.push((index, Constraint { line, fields }));
        } else if let Some(inner) = call(body, "unique") {
            self.unique(line, inner, Some(owner))?;
        } else {
            table.notes.push(body);
        }
        Ok(())
    }

    fn resolve(mut self, mut diagnostics: Diagnostics) -> Result<Schema<'a>> {
        for table in &self.model.tables {
            if table.fields.is_empty() && table.notes.is_empty() {
                diagnostics.add(
                    table.line,
                    format!("table \"{}\" is empty (no fields or notes)", table.name),
                )?;
            }
        }
        for (index, decl) in self.primary {
            let table = &mut self.model.tables[index];
            if table.fields.iter().any(|f| f.kind == "pk") {
                diagnostics.add(decl.line,format!(r#"table "{}" cannot combine a single pk ("<field>: pk") with pk(...) (use one or the other)"#,table.name))?;
            } else if diagnostics.known(table, &decl, "pk")? {
                table.pk = decl.fields;
            }
        }
        for (owner, declarations) in self.unique {
            let Some(index) = self.by_name.get(owner) else {
                for decl in declarations {
                    diagnostics.add(
                        decl.line,
                        format!("unique(...) table \"{owner}\" is not declared"),
                    )?;
                }
                continue;
            };
            let table = &mut self.model.tables[*index];
            let mut pk = table.pk.clone();
            if pk.is_empty()
                && let Some(field) = table.fields.iter().find(|f| f.kind == "pk")
            {
                pk.push(field.name);
            }
            pk.sort_unstable();
            let mut accepted = HashSet::new();
            for decl in declarations {
                if !diagnostics.known(table, &decl, "unique")? {
                    continue;
                }
                let mut key = decl.fields.clone();
                key.sort_unstable();
                if key == pk {
                    diagnostics.add(decl.line,format!("unique({}) has the same columns as the pk — the pk is already unique, so unique is redundant",decl.fields.join(", ")))?;
                } else if !accepted.insert(key) {
                    diagnostics.add(
                        decl.line,
                        format!(
                            "table \"{owner}\" declares unique({}) twice (same columns)",
                            decl.fields.join(", ")
                        ),
                    )?;
                } else {
                    table.unique.push(decl.fields);
                }
            }
        }
        for table in &self.model.tables {
            for (field_index, f) in table.fields.iter().enumerate() {
                let mut seen = HashSet::new();
                for &to in &f.targets {
                    if !self.by_name.contains_key(to) {
                        diagnostics.add(
                            f.line,
                            format!(
                                "\"{}.{}\" references table \"{to}\", which is not declared",
                                table.name, f.name
                            ),
                        )?;
                    } else if seen.insert(to) {
                        diagnostics.reserve(80 + table.name.len() + f.name.len() + to.len())?;
                        self.model.edges.push(Edge {
                            from: table.name,
                            field_index,
                            field: f.name,
                            to,
                            list: f.kind == "fkList",
                        });
                    }
                }
            }
        }
        Ok(Schema {
            model: self.model,
            errors: diagnostics.errors,
        })
    }
}

// A long name can occur in many diagnostics and foreign keys.
struct Diagnostics {
    errors: Vec<Diagnostic>,
    remaining: usize,
}

impl Diagnostics {
    fn reserve(&mut self, bytes: usize) -> Result<()> {
        self.remaining = self.remaining.checked_sub(bytes).ok_or("limit")?;
        Ok(())
    }

    fn add(&mut self, line: usize, message: String) -> Result<()> {
        self.reserve(32 + message.len())?;
        self.errors.push(Diagnostic { line, message });
        Ok(())
    }

    fn known(&mut self, table: &Table<'_>, decl: &Constraint<'_>, kind: &str) -> Result<bool> {
        let missing: Vec<_> = decl
            .fields
            .iter()
            .copied()
            .filter(|name| !table.names.contains(name))
            .collect();
        if missing.is_empty() {
            return Ok(true);
        }
        self.add(
            decl.line,
            format!(
                "{kind}(...) field \"{}\" is not declared",
                missing.join(", ")
            ),
        )?;
        Ok(false)
    }
}

fn parse(source: &str) -> Result<Schema<'_>> {
    let mut parser = Parser::default();
    let mut diagnostics = Diagnostics {
        errors: Vec::new(),
        remaining: 8 << 20,
    };
    for (line, raw) in source.split('\n').enumerate() {
        if line > 100_000 {
            return Err("limit");
        }
        if let Err(message) = parser.read(line, raw) {
            diagnostics.add(line, message)?;
        }
    }
    parser.resolve(diagnostics)
}

pub(crate) fn batch(inputs: &[String]) -> Result<Vec<Schema<'_>>> {
    if inputs.iter().map(String::len).sum::<usize>() > 2 << 20 {
        return Err("limit");
    }
    inputs.iter().map(|source| parse(source)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_declaration_order_and_partial_models() {
        let result = parse("unique(T.b)\nT:\n  a: string\n  b: fk[](T|T|x)\n  pk(a,b)\n  unique(b,a)\n  unique(b)\n  state: enum(On|\"Off\")").unwrap();
        assert_eq!(result.model.tables[0].pk, ["a", "b"]);
        assert_eq!(result.model.tables[0].unique, [["b"]]);
        assert_eq!(result.model.edges.len(), 1);
        assert_eq!(
            result.errors.iter().map(|d| d.line).collect::<Vec<_>>(),
            [5, 6, 3]
        );
    }
}
