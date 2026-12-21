//! Franc 6 uses occurrence counts and zero-based model weights over UTF-16
//! trigrams. Accumulate just the corrections to the missing-trigram penalty.
//! Ties retain the order of the model supplied by the host.
use crate::Result;
use serde::Deserialize;
use std::{cell::RefCell, collections::HashMap};

type Gram = [u16; 3];
type Models = HashMap<String, Vec<(String, String)>>;
type Ranking = Vec<(String, f64)>;

#[derive(Deserialize)]
pub(crate) struct Batch {
    models: Option<Models>,
    samples: Vec<Sample>,
    keep: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct Sample {
    script: String,
    text: String,
    length: usize,
}

struct Model {
    codes: Vec<String>,
    weights: HashMap<Gram, Vec<(usize, i32)>>,
}

impl Model {
    fn build(languages: Vec<(String, String)>) -> Result<Self> {
        if languages.is_empty() || languages.len() > 256 {
            return Err("invalid");
        }
        let mut model = Model {
            codes: Vec::new(),
            weights: HashMap::new(),
        };
        for (index, (code, source)) in languages.into_iter().enumerate() {
            if code.len() != 3 {
                return Err("invalid");
            }
            model.codes.push(code);
            for (weight, gram) in source.split('|').enumerate() {
                if weight >= 300 {
                    return Err("invalid");
                }
                let mut units = gram.encode_utf16();
                let key = [units.next(), units.next(), units.next(), units.next()];
                let [Some(a), Some(b), Some(c), None] = key else {
                    return Err("invalid");
                };
                let entries = model.weights.entry([a, b, c]).or_default();
                if entries.last().is_none_or(|&(i, _)| i != index) {
                    entries.push((index, weight as i32));
                }
            }
        }
        Ok(model)
    }

    fn rank(&self, sample: &Sample, keep: Option<&[String]>) -> Ranking {
        let mut counts = HashMap::new();
        let mut a = None;
        let mut b = u16::from(b' ');
        for c in sample.text.encode_utf16().chain([u16::from(b' ')]) {
            if let Some(first) = a {
                *counts.entry([first, b, c]).or_insert(0i32) += 1;
            }
            a = Some(b);
            b = c;
        }
        let mut distances = vec![300 * counts.len() as i32; self.codes.len()];
        for (gram, count) in counts {
            if let Some(entries) = self.weights.get(&gram) {
                for &(index, weight) in entries {
                    distances[index] += (count - weight - 1).abs() - 300;
                }
            }
        }
        let mut ordered: Vec<_> = self.codes.iter().zip(distances).collect();
        ordered.sort_by_key(|(_, distance)| *distance);
        let min = ordered[0].1;
        let scale = (sample.length as i32 * 300 - min) as f64;
        ordered
            .into_iter()
            .enumerate()
            .filter_map(|(i, (code, distance))| {
                if i > 0 && keep.is_some_and(|codes| !codes.contains(code)) {
                    return None;
                }
                let score = if scale == 0.0 {
                    0.0
                } else {
                    1.0 - (distance - min) as f64 / scale
                };
                Some((code.clone(), score))
            })
            .collect()
    }
}

thread_local! {
    // Only the immutable language profiles survive a request, never input prose.
    static MODELS: RefCell<HashMap<String, Model>> = RefCell::new(HashMap::new());
}

pub(crate) fn rank(batch: Batch) -> Result<Vec<Ranking>> {
    if batch.samples.len() > 4096 {
        return Err("limit");
    }
    MODELS.with_borrow_mut(|models| {
        if let Some(data) = batch.models {
            if data.len() > 32 || data.values().map(Vec::len).sum::<usize>() > 512 {
                return Err("limit");
            }
            *models = data
                .into_iter()
                .map(|(script, entries)| Ok((script, Model::build(entries)?)))
                .collect::<Result<_>>()?;
        }
        if models.is_empty() {
            return Err("model");
        }
        batch
            .samples
            .into_iter()
            .map(|sample| {
                if sample.length > 2048 || sample.text.len() > 8192 || sample.script.len() > 64 {
                    return Err("limit");
                }
                Ok(if let Some(model) = models.get(&sample.script) {
                    model.rank(&sample, batch.keep.as_deref())
                } else {
                    vec![(sample.script, 1.0)]
                })
            })
            .collect()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_grams_and_stable_ties() {
        let model = Model::build(vec![
            ("one".into(), " aa|aaa|aa ".into()),
            ("two".into(), " aa|aaa|aa ".into()),
            ("thr".into(), "xyz".into()),
        ])
        .unwrap();
        let input = Sample {
            script: "Latin".into(),
            text: "aaaa".into(),
            length: 4,
        };
        assert_eq!(
            model.rank(&input, None),
            [
                ("one".into(), 1.0),
                ("two".into(), 1.0),
                ("thr".into(), 1.0 - 898.0 / 1198.0)
            ]
        );
        assert_eq!(model.rank(&input, Some(&[])), [("one".into(), 1.0)]);
    }
}
