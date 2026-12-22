//! Combine ordered editor findings after the host resolves links and previews.
use crate::Result;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Deserialize)]
pub(crate) struct Page {
    conflicts: Vec<u64>,
    failed: Vec<String>,
    files: Vec<(String, u64)>,
    links: Vec<(String, u64)>,
    errors: Vec<String>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Conflict,
    Reference,
    Validation,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Issue {
    kind: Kind,
    line: u64,
}

// The host uses a greedy, single-line capture. Match the last qualifying
// quote on the first line when the diagnostic also contains a quoted title.
fn document_link(error: &str) -> Option<&str> {
    let first = error
        .strip_prefix("Document link \"")?
        .split(['\r', '\n', '\u{2028}', '\u{2029}'])
        .next()?;
    let end = ["\" is unresolved", "\" refers to a missing heading"]
        .iter()
        .filter_map(|suffix| first.rfind(suffix))
        .max()?;
    (end != 0).then_some(&first[..end])
}

fn message_line(error: &str) -> Result<u64> {
    let Some((line, _)) = error
        .strip_prefix('L')
        .and_then(|rest| rest.split_once(':'))
    else {
        return Ok(0);
    };
    if line.is_empty() || !line.bytes().all(|byte| byte.is_ascii_digit()) {
        return Ok(0);
    }
    // Line numbers must round-trip through a JavaScript number.
    let value = line.parse::<u64>().map_err(|_| "invalid")?;
    if value > (1 << 53) - 1 {
        return Err("invalid");
    }
    Ok(value)
}

// Remove prefixes already covered by a shorter one. The last string no
// greater than the error is then the only possible matching prefix.
fn preview_prefixes(failed: &[String]) -> Vec<String> {
    let mut prefixes: Vec<_> = failed
        .iter()
        .flat_map(|file| {
            let name = file.strip_prefix("figures/").unwrap_or(file);
            [format!("{file}:"), format!("\"{name}\" is not in figures/")]
        })
        .collect();
    prefixes.sort_unstable();
    prefixes.dedup_by(|current, previous| current.starts_with(previous.as_str()));
    prefixes
}

pub(crate) fn aggregate(page: &Page) -> Result<Vec<Issue>> {
    let count = page.conflicts.len()
        + page.failed.len()
        + page.files.len()
        + page.links.len()
        + page.errors.len();
    if count > 100_000 {
        return Err("limit");
    }
    let failed: HashSet<_> = page.failed.iter().collect();
    let prefixes = preview_prefixes(&page.failed);
    let mut occupied = HashSet::new();
    let mut issues = Vec::new();
    for &line in &page.conflicts {
        occupied.insert(line);
        issues.push(Issue {
            kind: Kind::Conflict,
            line,
        });
    }
    for (file, line) in &page.files {
        if failed.contains(file) {
            occupied.insert(*line);
            issues.push(Issue {
                kind: Kind::Reference,
                line: *line,
            });
        }
    }
    let mut positions: HashMap<&str, VecDeque<u64>> = HashMap::new();
    for (url, line) in &page.links {
        positions.entry(url).or_default().push_back(*line);
    }
    for error in &page.errors {
        if let Some(url) = document_link(error) {
            let line = positions
                .get_mut(url)
                .and_then(VecDeque::pop_front)
                .unwrap_or(0);
            occupied.insert(line);
            issues.push(Issue {
                kind: Kind::Reference,
                line,
            });
            continue;
        }
        let end = prefixes.partition_point(|prefix| prefix <= error);
        if end != 0 && error.starts_with(&prefixes[end - 1]) {
            continue;
        }
        let line = message_line(error)?;
        if line != 0 && !occupied.insert(line) {
            continue;
        }
        let lower = error.to_ascii_lowercase();
        let kind = if ["link", "reference", "file preview"]
            .iter()
            .any(|key| lower.contains(key))
        {
            Kind::Reference
        } else {
            Kind::Validation
        };
        issues.push(Issue { kind, line });
    }
    Ok(issues)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_greedy_links_and_exact_line_prefixes() {
        assert_eq!(
            document_link(
                "Document link \"a\" is unresolved \"b\" refers to a missing heading: test"
            ),
            Some("a\" is unresolved \"b")
        );
        assert_eq!(
            document_link("Document link \"a\u{2028}b\" is unresolved"),
            None
        );
        assert_eq!(document_link("Document link \"\" is unresolved"), None);
        assert_eq!(message_line("L0004: invalid"), Ok(4));
        assert_eq!(message_line("L+4: invalid"), Ok(0));
        assert_eq!(message_line("L4294967296: large"), Ok(1 << 32));
        assert_eq!(message_line("L9007199254740991: exact"), Ok((1 << 53) - 1));
        assert_eq!(message_line("L9007199254740992: overflow"), Err("invalid"));
    }

    #[test]
    fn prefers_authored_references_and_preserves_unlocated_errors() {
        let page = Page {
            conflicts: vec![1],
            failed: vec![
                "figures/a".into(),
                "figures/a:b".into(),
                "figures/a:c".into(),
            ],
            files: vec![("figures/a:b".into(), 3), ("missing".into(), 6)],
            links: vec![("doc.md".into(), 4), ("doc.md".into(), 7)],
            errors: [
                "figures/a:d",
                "\"a:b\" is not in figures/",
                "L3: also missing",
                "L1: repeated",
                "Document link \"doc.md\" is unresolved",
                "L4: duplicate",
                "Document link \"doc.md\" is unresolved",
                "Document link \"doc.md\" is unresolved",
                "L8: FiLe PrEvIeW",
                "L8: other",
                "no line",
                "no line",
            ]
            .map(String::from)
            .into(),
        };
        use Kind::{Conflict, Reference, Validation};
        let expected = [
            (Conflict, 1),
            (Reference, 3),
            (Reference, 4),
            (Reference, 7),
            (Reference, 0),
            (Reference, 8),
            (Validation, 0),
            (Validation, 0),
        ]
        .map(|(kind, line)| Issue { kind, line });
        assert_eq!(aggregate(&page).unwrap(), expected);
    }
}
