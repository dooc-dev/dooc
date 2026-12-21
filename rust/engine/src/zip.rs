//! A binary batch avoids JSON arrays and base64 copies for arbitrary files.
//! DOCZ, protocol, request id, entry count, then (u16 name length, u32 size,
//! UTF-8 name, data) in little endian. Success echoes the first 12 bytes.
use crate::{MAX_OUTPUT, Result, VERSION};
use miniz_oxide::deflate::compress_to_vec;

fn take<'a>(input: &mut &'a [u8], size: usize) -> Result<&'a [u8]> {
    input.split_off(..size).ok_or("invalid")
}

fn read32(input: &mut &[u8]) -> Result<u32> {
    Ok(u32::from_le_bytes(take(input, 4)?.try_into().unwrap()))
}

pub(crate) fn archive(input: &[u8]) -> Result<Vec<u8>> {
    let mut data = &input[4..];
    if read32(&mut data)? != VERSION {
        return Err("version");
    }
    read32(&mut data)?;
    let count = u16::try_from(read32(&mut data)?).map_err(|_| "limit")?;
    let mut out = input[..12].to_vec();
    let mut directory = Vec::new();
    for _ in 0..count {
        let length = u16::from_le_bytes(take(&mut data, 2)?.try_into().unwrap());
        let size = read32(&mut data)?;
        let name = take(&mut data, length as usize)?;
        std::str::from_utf8(name).map_err(|_| "invalid")?;
        let file = take(&mut data, size as usize)?;
        let body = compress_to_vec(file, 6);
        if out.len() + directory.len() + body.len() + 2 * name.len() + 76 + 22 > MAX_OUTPUT {
            return Err("limit");
        }
        let offset = (out.len() - 12) as u32;

        // ZIP 2.0, UTF-8, deflate, 1980-01-01 00:00. Share fields with the central header.
        out.extend_from_slice(b"PK\x03\x04");
        let common = out.len();
        for field in [20u16, 0x0800, 8, 0, 33] {
            out.extend_from_slice(&field.to_le_bytes());
        }
        for field in [crc32fast::hash(file), body.len() as u32, size] {
            out.extend_from_slice(&field.to_le_bytes());
        }
        out.extend_from_slice(&length.to_le_bytes());
        out.extend_from_slice(&[0, 0]);
        directory.extend_from_slice(b"PK\x01\x02\x1e\x03");
        directory.extend_from_slice(&out[common..]);
        directory.extend_from_slice(&[0; 6]);
        directory.extend_from_slice(&(0o100644u32 << 16).to_le_bytes());
        directory.extend_from_slice(&offset.to_le_bytes());
        directory.extend_from_slice(name);
        out.extend_from_slice(name);
        out.extend_from_slice(&body);
    }
    if !data.is_empty() {
        return Err("invalid");
    }
    let offset = (out.len() - 12) as u32;
    out.extend_from_slice(&directory);
    out.extend_from_slice(b"PK\x05\x06\0\0\0\0");
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&(directory.len() as u32).to_le_bytes());
    out.extend_from_slice(&offset.to_le_bytes());
    out.extend_from_slice(&[0, 0]);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn truncated_and_extra_bytes_are_rejected() {
        let data = b"DOCZ\x01\0\0\0\x04\0\0\0\x01\0\0\0\x01\0\x02\0\0\0xok";
        for end in 4..data.len() {
            assert_eq!(archive(&data[..end]), Err("invalid"));
        }
        assert_eq!(&archive(data).unwrap()[12..16], b"PK\x03\x04");
        let mut extra = data.to_vec();
        extra.push(1);
        assert_eq!(archive(&extra), Err("invalid"));
    }
}
