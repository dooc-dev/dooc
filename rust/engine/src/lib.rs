//! Synchronous, data-only operations shared by Node and the workspace worker.
#![forbid(unsafe_code)]

mod analysis;
mod blocks;
mod coordinates;
mod delimited;
mod inline;
mod labels;
mod language;
mod markdown;
mod render;
mod resources;
mod revisions;
mod zip;

use serde::{Deserialize, Serialize};

pub const VERSION: u32 = 1;
pub const MAX_INPUT: usize = 32 << 20;
const MAX_OUTPUT: usize = 64 << 20;
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize)]
struct Request {
    v: u32,
    id: u32,
    op: Operation,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Operation {
    Anchors(Vec<String>),
    Inline(String),
    Render(Vec<render::Block>),
    Resources(String),
    Versions(revisions::History),
    Changes(revisions::Snapshots),
    Language(language::Batch),
    Delimited(delimited::Table),
    Positions(Vec<coordinates::Document>),
    Markdown(Vec<markdown::Document>),
}

#[derive(Serialize)]
struct Reply<T> {
    v: u32,
    id: u32,
    result: T,
}

fn reply(id: u32, result: impl Serialize) -> Result<Vec<u8>> {
    let bytes = serde_json::to_vec(&Reply {
        v: VERSION,
        id,
        result,
    })
    .map_err(|_| "encode")?;
    if bytes.len() > MAX_OUTPUT {
        return Err("limit");
    }
    Ok(bytes)
}

fn dispatch(input: &[u8]) -> Result<Vec<u8>> {
    if input.len() > MAX_INPUT {
        return Err("limit");
    }
    if input.starts_with(b"DOCZ") {
        return zip::archive(input);
    }
    let Request { v, id, op } = serde_json::from_slice(input).map_err(|_| "invalid")?;
    if v != VERSION {
        return Err("version");
    }
    match op {
        Operation::Anchors(labels) => reply(id, blocks::anchors(labels)),
        Operation::Inline(text) => reply(id, inline::parse(text)?),
        Operation::Render(blocks) => reply(id, render::render(blocks)?),
        Operation::Resources(text) => reply(id, resources::scan(text)?),
        Operation::Versions(history) => reply(id, revisions::select(history)?),
        Operation::Changes(snapshots) => reply(id, revisions::changes(&snapshots)),
        Operation::Language(batch) => reply(id, language::rank(batch)?),
        Operation::Delimited(table) => reply(id, delimited::parse(table)?),
        Operation::Positions(batch) => reply(id, coordinates::convert(batch)?),
        Operation::Markdown(batch) => reply(id, markdown::batch(batch)?),
    }
}

pub fn execute(input: &[u8]) -> Vec<u8> {
    dispatch(input)
        .unwrap_or_else(|code| format!(r#"{{"v":{VERSION},"error":"{code}"}}"#).into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unknown_protocol_and_invalid_messages() {
        assert_eq!(dispatch(b""), Err("invalid"));
        assert_eq!(
            dispatch(br#"{"v":2,"id":0,"op":{"positions":[]}}"#),
            Err("version")
        );
        assert_eq!(
            dispatch(br#"{"v":1,"id":1,"op":{"other":[]}}"#),
            Err("invalid")
        );
        assert_eq!(
            dispatch(br#"{"v":1,"id":2,"op":{"positions":[]}}"#).unwrap(),
            br#"{"v":1,"id":2,"result":[]}"#
        );
    }
}
