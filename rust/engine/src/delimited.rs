//! DOCT requests contain the protocol and request id, a separator byte, and
//! UTF-8 source. Responses contain width, cell count, concatenated UTF-8 cells
//! and their cumulative UTF-16 end offsets. A zero width carries a diagnostic.
use crate::{Result, VERSION};

fn diagnostic(input: &[u8], message: &str) -> Vec<u8> {
    let mut output = input[..12].to_vec();
    output.extend_from_slice(&[0; 8]);
    output.extend_from_slice(message.as_bytes());
    output
}

pub(crate) fn parse(input: &[u8]) -> Result<Vec<u8>> {
    if input.len() < 13 || !matches!(input[12], b',' | b'\t') {
        return Err("invalid");
    }
    if input[4..8] != VERSION.to_le_bytes() {
        return Err("version");
    }
    let separator = input[12];
    let text = std::str::from_utf8(&input[13..]).map_err(|_| "invalid")?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut bytes = text.bytes().peekable();
    let mut out = Vec::with_capacity(text.len() + 20);
    out.extend_from_slice(&input[..12]);
    out.extend_from_slice(&[0; 8]);
    let mut ends = Vec::new();
    let mut quoted = false;
    let mut closed = false;
    let mut position = 0u32;
    let mut width = 0usize;
    let mut row_start = 0;
    let mut uneven = false;
    // One final boundary flushes an unterminated row. Check all quotes before
    // reporting uneven widths so multiple errors keep their original order.
    loop {
        let next = bytes.next();
        if next.is_none() && quoted {
            return Ok(diagnostic(input, "Unclosed quoted field"));
        }
        let mut ch = next.unwrap_or(b'\n');
        if ch == b'\r' {
            bytes.next_if_eq(&b'\n');
            ch = b'\n';
        }
        let empty = ends.last().copied().unwrap_or_default() == position;
        if quoted {
            if ch == b'"' && bytes.next_if_eq(&b'"').is_none() {
                closed = true;
                quoted = false;
                continue;
            }
        } else if ch == b'"' && empty && !closed {
            quoted = true;
            continue;
        } else if ch == separator || ch == b'\n' {
            if ch != b'\n' || !empty || closed || ends.len() != row_start {
                if ends.len() >= 1_000_000 {
                    return Err("limit");
                }
                ends.push(position);
                closed = false;
                if ch == b'\n' {
                    let n = ends.len() - row_start;
                    if width == 0 {
                        width = n;
                    }
                    uneven |= width != n;
                    row_start = ends.len();
                }
            }
            if next.is_none() {
                break;
            }
            continue;
        } else if ch == b'"' || closed {
            return Ok(diagnostic(input, "Unexpected text after a quoted field"));
        }
        // Input has already passed UTF-8 validation. Count one UTF-16 unit
        // per leading byte, plus the second surrogate for astral characters.
        position += match ch {
            0x80..=0xbf => 0,
            0xf0.. => 2,
            _ => 1,
        };
        out.push(ch);
    }
    if width == 0 || uneven {
        return Ok(diagnostic(input, "Expected equally sized rows"));
    }
    out[12..16].copy_from_slice(&(width as u32).to_le_bytes());
    out[16..20].copy_from_slice(&(ends.len() as u32).to_le_bytes());
    for end in ends {
        out.extend_from_slice(&end.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn table(text: &str) -> Vec<u8> {
        let mut request = b"DOCT\x01\0\0\0\x02\0\0\0,".to_vec();
        request.extend_from_slice(text.as_bytes());
        parse(&request).unwrap()
    }
    #[test]
    fn quoted_newlines_and_blank_cells() {
        let bytes = table("\u{feff}🚀,b\r\n\n\"c\rd\",\"\"");
        assert_eq!(&bytes[12..20], &[2, 0, 0, 0, 4, 0, 0, 0]);
        assert_eq!(&bytes[20..bytes.len() - 16], "🚀bc\nd".as_bytes());
        assert_eq!(
            &bytes[bytes.len() - 16..],
            &[2, 0, 0, 0, 3, 0, 0, 0, 6, 0, 0, 0, 6, 0, 0, 0]
        );
        assert_eq!(&table("a,")[12..20], &[2, 0, 0, 0, 2, 0, 0, 0]);
        assert_eq!(&table("a,\n\"bad")[20..], b"Unclosed quoted field");
        assert_eq!(parse(b"DOCT"), Err("invalid"));
    }
}
