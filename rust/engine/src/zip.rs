//! ZIP records use a binary format to avoid base64 and JSON copies.
//! DOCZ carries full entries. DOCH carries the same names and lengths with
//! an out-of-line CRC and compressed length instead of the body. Its response
//! begins with insertion offsets for those bodies. DOCB compresses one slice.
use crate::{MAX_OUTPUT, Result, VERSION};
use miniz_oxide::deflate::{
    compress_to_vec,
    core::{CompressorOxide, create_comp_flags_from_zip_params},
    stream::deflate,
};
use miniz_oxide::{MZFlush, MZStatus};

fn take<'a>(input: &mut &'a [u8], size: usize) -> Result<&'a [u8]> {
    input.split_off(..size).ok_or("invalid")
}

fn read32(input: &mut &[u8]) -> Result<u32> {
    Ok(u32::from_le_bytes(take(input, 4)?.try_into().unwrap()))
}

// Recompressing large PNG and JPEG streams with a deep match search costs
// more than it saves. Keep the full search for sources and viewer scripts.
fn level(data: &[u8]) -> u8 {
    if data.len() >= 64 << 10
        && (data.starts_with(b"\x89PNG\r\n\x1a\n") || data.starts_with(b"\xff\xd8\xff"))
    {
        1
    } else {
        6
    }
}

// No mutable state crosses calls. A non-final slice ends on a byte boundary.
// The next compressor starts with an empty dictionary, so all distances are
// local to its slice and the concatenation is one valid raw DEFLATE stream.
fn block(mut data: &[u8], mut out: Vec<u8>) -> Result<Vec<u8>> {
    let mut crc = crc32fast::Hasher::new_with_initial(read32(&mut data)?);
    let last = take(&mut data, 1)?[0];
    if last > 1 || data.len() > 8 << 20 {
        return Err("limit");
    }
    crc.update(data);
    out.extend_from_slice(&crc.finalize().to_le_bytes());
    if last == 1 {
        out.extend_from_slice(&compress_to_vec(data, level(data)));
    } else {
        let mut compressor =
            CompressorOxide::new(create_comp_flags_from_zip_params(level(data).into(), 0, 0));
        let base = out.len();
        out.resize(base + data.len() + data.len() / 8 + 65536, 0);
        let result = deflate(&mut compressor, data, &mut out[base..], MZFlush::Sync);
        if result.status != Ok(MZStatus::Ok)
            || result.bytes_consumed != data.len()
            || base + result.bytes_written == out.len()
        {
            return Err("limit");
        }
        out.truncate(base + result.bytes_written);
    }
    Ok(out)
}

pub(crate) fn archive(input: &[u8]) -> Result<Vec<u8>> {
    let mut data = &input[4..];
    if read32(&mut data)? != VERSION {
        return Err("version");
    }
    read32(&mut data)?;
    let mut out = input[..12].to_vec();
    if input.starts_with(b"DOCB") {
        return block(data, out);
    }
    let detached = input.starts_with(b"DOCH");
    let count = u16::try_from(read32(&mut data)?).map_err(|_| "limit")?;
    if detached {
        out.resize(12 + usize::from(count) * 4, 0);
    }
    let mut offset = 0u32;
    let mut directory = Vec::new();
    for index in 0..usize::from(count) {
        let length = u16::from_le_bytes(take(&mut data, 2)?.try_into().unwrap());
        let size = read32(&mut data)?;
        let name = take(&mut data, length as usize)?;
        std::str::from_utf8(name).map_err(|_| "invalid")?;
        let (crc, compressed, body) = if detached {
            (read32(&mut data)?, read32(&mut data)?, Vec::new())
        } else {
            let file = take(&mut data, size as usize)?;
            let body = compress_to_vec(file, level(file));
            (crc32fast::hash(file), body.len() as u32, body)
        };
        if out.len() + directory.len() + body.len() + 2 * name.len() + 76 + 22 > MAX_OUTPUT {
            return Err("limit");
        }
        let start = out.len();
        // ZIP 2.0, UTF-8, deflate, 1980-01-01 00:00. Share fields with the central header.
        out.extend_from_slice(b"PK\x03\x04");
        let common = out.len();
        for field in [20u16, 0x0800, 8, 0, 33] {
            out.extend_from_slice(&field.to_le_bytes());
        }
        for field in [crc, compressed, size] {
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
        offset = offset
            .checked_add((out.len() - start) as u32)
            .and_then(|n| n.checked_add(compressed))
            .ok_or("limit")?;
        if detached {
            let at = 12 + 4 * index;
            let end = out.len() as u32;
            out[at..at + 4].copy_from_slice(&end.to_le_bytes());
        }
        out.extend_from_slice(&body);
    }
    if !data.is_empty() {
        return Err("invalid");
    }
    offset
        .checked_add(directory.len() as u32 + 22)
        .ok_or("limit")?;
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
