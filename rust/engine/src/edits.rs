//! Validate UTF-16 edits against one immutable snapshot. The host owns the
//! original strings, so only coordinates need to cross the binding.
use crate::Result;
use serde::Deserialize;

#[derive(Deserialize)]
pub(crate) struct Replacements {
    length: usize,
    changes: Vec<[usize; 2]>,
}

pub(crate) fn plan(request: Replacements) -> Result<Vec<usize>> {
    let Replacements { length, changes } = request;
    if changes.len() > 100_000 {
        return Err("limit");
    }
    let mut order: Vec<_> = (0..changes.len()).collect();
    // Insertions at one cursor appear in reverse application order.
    order.sort_unstable_by_key(|&i| (changes[i][0], std::cmp::Reverse(i)));
    let mut cursor = 0;
    for &i in &order {
        let [from, to] = changes[i];
        if from < cursor || from > to || to > length {
            return Err("position");
        }
        cursor = to;
    }
    Ok(order)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order(changes: Vec<[usize; 2]>) -> Result<Vec<usize>> {
        plan(Replacements { length: 7, changes })
    }

    #[test]
    fn positions_use_the_unmodified_snapshot() {
        assert_eq!(order(vec![[5, 7], [0, 1], [7, 7]]).unwrap(), [1, 0, 2]);
        assert_eq!(order(vec![[0, 0], [0, 0]]).unwrap(), [1, 0]);
        assert_eq!(order(vec![[0, 3], [1, 4]]), Err("position"));
        assert_eq!(order(vec![[5, 4]]), Err("position"));
        assert_eq!(order(vec![[7, 8]]), Err("position"));
    }
}
