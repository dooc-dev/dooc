use crate::Result;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub(crate) struct Document {
    id: String,
    text: String,
    bytes: Vec<usize>,
    utf16: Vec<usize>,
}

#[derive(Serialize)]
pub(crate) struct Positions {
    id: String,
    points: Vec<Point>,
}

#[derive(Serialize, Debug, PartialEq)]
pub(crate) struct Point {
    pub(crate) byte: usize,
    pub(crate) offset: usize,
    pub(crate) line: usize,
    pub(crate) column: usize,
}

// One entry for each non-ASCII scalar and each line break. Positions outside a
// scalar boundary are rejected, including the middle of a UTF-16 surrogate pair.
pub(crate) struct Index {
    lines: Vec<usize>,
    wide: Vec<(usize, usize)>,
    bytes: usize,
}

impl Index {
    pub(crate) fn new(text: &str) -> Self {
        let mut lines = vec![0];
        let mut wide = Vec::new();
        let mut offset = 0;
        for (byte, ch) in text.char_indices() {
            offset += ch.len_utf16();
            if !ch.is_ascii() {
                wide.push((byte + ch.len_utf8(), offset));
            }
            if ch == '\n' || (ch == '\r' && text.as_bytes().get(byte + 1) != Some(&b'\n')) {
                lines.push(offset);
            }
        }
        Self {
            lines,
            wide,
            bytes: text.len(),
        }
    }

    pub(crate) fn point(&self, text: &str, byte: usize) -> Result<Point> {
        if !text.is_char_boundary(byte) {
            return Err("position");
        }
        let index = self.wide.partition_point(|&(end, _)| end <= byte);
        let (end, units) = self.wide[..index].last().copied().unwrap_or_default();
        let offset = byte - end + units;
        let line = self.lines.partition_point(|&start| start <= offset);
        Ok(Point {
            byte,
            offset,
            line,
            column: offset - self.lines[line - 1] + 1,
        })
    }

    pub(crate) fn point_at_utf16(&self, text: &str, offset: usize) -> Result<Point> {
        if offset > self.bytes {
            return Err("position");
        }
        let index = self.wide.partition_point(|&(_, end)| end <= offset);
        let (end, units) = self.wide[..index].last().copied().unwrap_or_default();
        self.point(text, offset - units + end)
    }
}

pub(crate) fn convert(batch: Vec<Document>) -> Result<Vec<Positions>> {
    let mut remaining = 100_000usize;
    batch
        .into_iter()
        .map(|doc| {
            remaining = remaining
                .checked_sub(doc.bytes.len() + doc.utf16.len())
                .ok_or("limit")?;
            let index = Index::new(&doc.text);
            let points = doc
                .bytes
                .into_iter()
                .map(|b| index.point(&doc.text, b))
                .chain(
                    doc.utf16
                        .into_iter()
                        .map(|o| index.point_at_utf16(&doc.text, o)),
                )
                .collect::<Result<_>>()?;
            Ok(Positions { id: doc.id, points })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let text = "日😀\r\nA\rB\n";
        let index = Index::new(text);
        for (byte, _) in text.char_indices().chain([(text.len(), ' ')]) {
            let p = index.point(text, byte).unwrap();
            assert_eq!(index.point_at_utf16(text, p.offset), Ok(p));
        }
        assert_eq!(
            index.point(text, 9),
            Ok(Point {
                byte: 9,
                offset: 5,
                line: 2,
                column: 1
            })
        );
        assert_eq!(index.point_at_utf16(text, 2), Err("position"));
        assert_eq!(index.point(text, 4), Err("position"));
        assert_eq!(index.point_at_utf16(text, usize::MAX), Err("position"));
    }
}
