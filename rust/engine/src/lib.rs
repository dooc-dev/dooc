//! Synchronous, data-only operations shared by Node and the workspace worker.
#![forbid(unsafe_code)]

mod analysis;
mod application;
mod blocks;
mod collection;
mod coordinates;
mod delimited;
mod edits;
mod extensions;
mod geometry;
mod graph;
mod index;
mod inline;
mod issues;
mod labels;
mod language;
mod markdown;
mod patches;
mod phrasing;
mod placement;
mod records;
mod render;
mod resources;
mod revisions;
mod schema;
mod zip;

use serde::{Deserialize, Serialize};
use std::io::{self, Write};

pub const VERSION: u32 = 1;
pub const MAX_INPUT: usize = 32 << 20;
const MAX_OUTPUT: usize = 64 << 20;
type Result<T> = std::result::Result<T, &'static str>;

fn whitespace(ch: char) -> bool {
    ch == '\u{feff}' || (ch != '\u{85}' && ch.is_whitespace())
}

#[derive(Serialize)]
pub(crate) struct Diagnostic {
    pub(crate) line: usize,
    pub(crate) message: String,
}

#[derive(Deserialize)]
struct Request<T = Operation> {
    v: u32,
    id: u32,
    op: T,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Operation {
    Edits(edits::Replacements),
    Patches(Vec<[Vec<u32>; 2]>),
    Placement(placement::Diagram),
    GraphRoutes(geometry::Graph),
    SchemaRoutes(geometry::Schema),
    Anchors(Vec<String>),
    Graph(Vec<String>),
    Routes(Vec<index::Page>),
    Inventory(Vec<Vec<u32>>),
    RetainSources(index::Sources),
    Diagnostics(index::Findings),
    Issues(issues::Page),
    Collection(collection::Query),
    Records(Vec<String>),
    Schema(Vec<String>),
    Inline(String),
    VisibleText(Vec<String>),
    Render(Vec<render::Block>),
    Resources(String),
    Versions(revisions::History),
    Changes(revisions::Snapshots),
    Language(language::Batch),
    Positions(Vec<coordinates::Document>),
    Markdown(Vec<markdown::Document>),
}

#[derive(Serialize)]
struct Reply<T> {
    v: u32,
    id: u32,
    result: T,
}

// Stop during serialization. A compact request can expand into many
// source spans, repeated labels or escaped HTML strings.
struct Output<const LIMIT: usize>(Vec<u8>);

impl<const LIMIT: usize> Write for Output<LIMIT> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > LIMIT - self.0.len() {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn reply(id: u32, result: impl Serialize) -> Result<Vec<u8>> {
    let mut output = Output::<MAX_OUTPUT>(Vec::new());
    serde_json::to_writer(
        &mut output,
        &Reply {
            v: VERSION,
            id,
            result,
        },
    )
    .map_err(|error| if error.is_io() { "limit" } else { "encode" })?;
    Ok(output.0)
}

fn dispatch(input: &[u8]) -> Result<Vec<u8>> {
    if input.len() > MAX_INPUT {
        return Err("limit");
    }
    if matches!(input.get(..4), Some(b"DOCZ" | b"DOCH" | b"DOCB")) {
        return zip::archive(input);
    }
    if input.starts_with(b"DOCA") {
        return application::encode(input);
    }
    if input.starts_with(b"DOCT") {
        return delimited::parse(input);
    }
    if input.starts_with(b"DOCE") || input.starts_with(b"DOCC") {
        return extensions::inspect(input);
    }
    let Request { v, id, op }: Request = serde_json::from_slice(input).map_err(|_| "invalid")?;
    if v != VERSION {
        return Err("version");
    }
    match op {
        Operation::Edits(edits) => reply(id, edits::plan(edits)?),
        Operation::Patches(pairs) => reply(id, patches::batch(pairs)?),
        Operation::Placement(diagram) => reply(id, placement::place(diagram)?),
        Operation::GraphRoutes(graph) => reply(id, geometry::graph(graph)?),
        Operation::SchemaRoutes(schema) => reply(id, geometry::schema(schema)?),
        Operation::Anchors(labels) => reply(id, blocks::anchors(labels)),
        Operation::Schema(batch) => reply(id, schema::batch(&batch)?),
        Operation::Graph(batch) => reply(id, graph::batch(&batch)?),
        Operation::Routes(pages) => reply(id, index::routes(&pages)?),
        Operation::Inventory(paths) => reply(id, index::inventory(paths)?),
        Operation::RetainSources(sources) => reply(id, index::retained(&sources)),
        Operation::Diagnostics(findings) => reply(id, index::diagnostics(&findings)),
        Operation::Issues(page) => reply(id, issues::aggregate(&page)?),
        Operation::Collection(query) => reply(id, collection::select(query)?),
        Operation::Records(sources) => reply(id, records::batch(&sources)?),
        Operation::Inline(text) => reply(id, inline::parse(text)?),
        Operation::VisibleText(texts) => reply(id, inline::visible(&texts)?),
        Operation::Render(blocks) => reply(id, render::render(blocks)?),
        Operation::Resources(text) => reply(id, resources::scan(text)?),
        Operation::Versions(history) => reply(id, revisions::select(history)?),
        Operation::Changes(snapshots) => reply(id, revisions::changes(&snapshots)),
        Operation::Language(batch) => reply(id, language::rank(batch)?),
        Operation::Positions(batch) => reply(id, coordinates::convert(batch)?),
        Operation::Markdown(batch) => reply(id, markdown::batch(batch)?),
    }
}

fn response(result: Result<Vec<u8>>) -> Vec<u8> {
    result.unwrap_or_else(|code| format!(r#"{{"v":{VERSION},"error":"{code}"}}"#).into_bytes())
}

pub fn execute(input: &[u8]) -> Vec<u8> {
    response(dispatch(input))
}

// Standalone browser widgets link only the operations they can perform.
// Keep the full compiler, language models and filesystem out of the UI.
pub mod widgets;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stops_writing_at_the_response_limit() {
        let mut output = Output::<4>(Vec::new());
        output.write_all(b"1234").unwrap();
        assert!(serde_json::to_writer(&mut output, &42).unwrap_err().is_io());
        assert_eq!(output.0, b"1234");
    }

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
