//! A raw HTML script element can hold 13 bits in two printable characters.
//! The 91 digits span '!' through '|' excluding '<', so archive data cannot
//! form a tag or comment. A final group of up to six bits takes one digit.
use crate::{Result, VERSION};

fn digit(value: u32) -> u8 {
    let code = b'!' + value as u8;
    code + u8::from(code >= b'<')
}

pub(crate) fn encode(input: &[u8]) -> Result<Vec<u8>> {
    let (header, data) = input.split_at_checked(12).ok_or("invalid")?;
    if header[4..8] != VERSION.to_le_bytes() {
        return Err("version");
    }
    let mut output = Vec::with_capacity(header.len() + (data.len() * 16).div_ceil(13));
    output.extend_from_slice(header);
    let mut bits = 0u32;
    let mut count = 0;
    for &byte in data {
        bits |= u32::from(byte) << count;
        count += 8;
        if count >= 13 {
            let pair = bits & 0x1fff;
            output.push(digit(pair % 91));
            output.push(digit(pair / 91));
            count -= 13;
            bits >>= 13;
        }
    }
    if count != 0 {
        output.push(digit(bits % 91));
        if count > 6 {
            output.push(digit(bits / 91));
        }
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_header_and_short_final_groups() {
        let header = b"DOCA\x01\0\0\0\x03\0\0\0";
        for (input, text) in [
            (&b""[..], &b""[..]),
            (b"M", b"o!"),
            (b"Ma", b"^$$"),
            (b"Man", b"^$b*"),
            (b"Man ", b"^$b*)"),
            (b"\x1b", b"=!"),
            (&[0xff, 0xff], b"\"|("),
        ] {
            assert_eq!(
                encode(&[header, input].concat()).unwrap(),
                [header, text].concat()
            );
        }
        assert_eq!(encode(b"DOCA"), Err("invalid"));
        assert_eq!(encode(&[0; 12]), Err("version"));
    }
}
