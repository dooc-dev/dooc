//! Bounded ZIP metadata for installed viewers. DOCE returns a count and
//! ten little-endian u32 fields per entry. DOCC returns one checksum.
//! Both frames echo the first 12 bytes, including protocol and request id.
//! Only the caller can decode paths, inflate bytes or install a package.
use crate::{Result, VERSION};

const MAX_BYTES: usize = 16 << 20;
const MAX_FILES: usize = 256;

fn short(data: &[u8], at: usize) -> Option<usize> {
    Some(u16::from_le_bytes(data.get(at..at + 2)?.try_into().ok()?) as usize)
}

fn word(data: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_le_bytes(data.get(at..at + 4)?.try_into().ok()?) as usize)
}

// Offsets and sizes in ZIP headers are untrusted u32s. Reject them before
// addition so the bounds are identical on wasm32 and 64-bit hosts.
fn directory(data: &[u8], out: &mut Vec<u8>) -> Option<()> {
    let last = data.len().checked_sub(22)?;
    let end = (last.saturating_sub(65535)..=last)
        .rev()
        .find(|&i| word(data, i) == Some(0x06054b50) && short(data, i + 20) == Some(last - i))?;
    let count = short(data, end + 10)?;
    let directory = word(data, end + 16)?;
    if word(data, end + 4)? != 0
        || !(1..=MAX_FILES).contains(&count)
        || short(data, end + 8)? != count
        || directory > end
        || word(data, end + 12)? != end - directory
    {
        return None;
    }
    out.extend_from_slice(&(count as u32).to_le_bytes());
    let mut at = directory;
    let mut remaining = MAX_BYTES;
    let mut ranges = Vec::with_capacity(count);
    for _ in 0..count {
        if at + 46 > end || word(data, at)? != 0x02014b50 {
            return None;
        }
        let flags = short(data, at + 8)?;
        let method = short(data, at + 10)?;
        let crc = word(data, at + 16)?;
        let packed = word(data, at + 20)?;
        let size = word(data, at + 24)?;
        let width = short(data, at + 28)?;
        let next = at + 46 + width + short(data, at + 30)? + short(data, at + 32)?;
        let kind = (word(data, at + 38)? >> 16) & 0xf000;
        let local = word(data, at + 42)?;
        remaining = remaining.checked_sub(size)?;
        if flags & !0x080e != 0
            || !matches!(method, 0 | 8)
            || (method == 0 && size != packed)
            || next > end
            || short(data, at + 34)? != 0
            || !matches!(kind, 0 | 0x8000 | 0x4000)
            || local > directory.checked_sub(30)?
            || word(data, local)? != 0x04034b50
            || short(data, local + 6)? != flags
            || short(data, local + 8)? != method
        {
            return None;
        }
        let local_width = short(data, local + 26)?;
        let start = local + 30 + local_width + short(data, local + 28)?;
        if packed > directory.checked_sub(start)?
            || ranges
                .iter()
                .any(|&(from, to)| local < to && start + packed > from)
        {
            return None;
        }
        ranges.push((local, start + packed));
        for field in [
            at + 46,
            width,
            local + 30,
            local_width,
            start,
            packed,
            size,
            method,
            kind,
            crc,
        ] {
            out.extend_from_slice(&(field as u32).to_le_bytes());
        }
        at = next;
    }
    (at == end).then_some(())
}

pub(crate) fn inspect(input: &[u8]) -> Result<Vec<u8>> {
    let header = input.get(..12).ok_or("invalid")?;
    if header[4..8] != VERSION.to_le_bytes() {
        return Err("version");
    }
    let data = &input[12..];
    if data.len() > MAX_BYTES {
        return Err("limit");
    }
    let mut out = header.to_vec();
    if header.starts_with(b"DOCC") {
        out.extend_from_slice(&crc32fast::hash(data).to_le_bytes());
    } else if directory(data, &mut out).is_none() {
        // Zero entries indicate an invalid archive. It is a user input
        // diagnostic, not a failed adapter or a reason to retry callbacks.
        out.truncate(12);
        out.extend_from_slice(&0u32.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::zip;

    #[test]
    fn rejects_truncated_and_invalid_directories_without_partial_results() {
        let mut data =
            zip::archive(b"DOCZ\x01\0\0\0\x04\0\0\0\x01\0\0\0\x01\0\x02\0\0\0xok").unwrap();
        data[..4].copy_from_slice(b"DOCE");
        let valid = inspect(&data).unwrap();
        assert_eq!(word(&valid, 12), Some(1));
        assert_eq!(valid.len(), 56);
        for cut in 12..data.len() {
            assert_eq!(word(&inspect(&data[..cut]).unwrap(), 12), Some(0));
        }
        let entry = 12 + word(&data, data.len() - 6).unwrap();
        for at in [entry + 42, entry + 20, entry + 24, data.len() - 6] {
            let mut invalid = data.clone();
            invalid[at..at + 4].copy_from_slice(&u32::MAX.to_le_bytes());
            assert_eq!(word(&inspect(&invalid).unwrap(), 12), Some(0));
        }
    }

    #[test]
    fn checksum_covers_only_the_payload() {
        let checksum = inspect(b"DOCC\x01\0\0\0\x04\0\0\x00123456789").unwrap();
        assert_eq!(word(&checksum, 12), Some(0xcbf43926));
    }
}
