use super::*;

fn run<'a, T: Deserialize<'a>>(
    input: &'a [u8],
    call: impl FnOnce(u32, T) -> Result<Vec<u8>>,
) -> Vec<u8> {
    let dispatch = || {
        let Request { v, id, op }: Request<T> =
            serde_json::from_slice(input).map_err(|_| "invalid")?;
        if v != VERSION {
            return Err("version");
        }
        call(id, op)
    };
    response(dispatch())
}

pub fn flow(input: &[u8]) -> Vec<u8> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Route {
        schema_routes: geometry::Schema,
    }
    run(input, |id, op: Route| {
        reply(id, geometry::schema(op.schema_routes)?)
    })
}

pub fn controls(input: &[u8]) -> Vec<u8> {
    if input.starts_with(b"DOCE") || input.starts_with(b"DOCC") {
        return response(extensions::inspect(input));
    }
    #[derive(Deserialize)]
    struct Filter {
        collection: collection::Query,
    }
    run(input, |id, op: Filter| {
        reply(id, collection::select(op.collection)?)
    })
}

pub fn data(input: &[u8]) -> Vec<u8> {
    if input.starts_with(b"DOCT") {
        return response(delimited::parse(input));
    }
    #[derive(Deserialize)]
    struct Batch {
        records: Vec<String>,
    }
    run(input, |id, op: Batch| {
        reply(id, records::batch(&op.records)?)
    })
}

pub fn preview(input: &[u8]) -> Vec<u8> {
    if input.starts_with(b"DOCT") {
        return response(delimited::parse(input));
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    enum Preview {
        Anchors(Vec<String>),
        Records(Vec<String>),
        Graph(Vec<String>),
        Schema(Vec<String>),
        Placement(placement::Diagram),
        GraphRoutes(geometry::Graph),
        SchemaRoutes(geometry::Schema),
    }
    run(input, |id, op| match op {
        Preview::Records(batch) => reply(id, records::batch(&batch)?),
        Preview::Anchors(labels) => reply(id, blocks::anchors(labels)),
        Preview::Graph(batch) => reply(id, graph::batch(&batch)?),
        Preview::Schema(batch) => reply(id, schema::batch(&batch)?),
        Preview::Placement(diagram) => reply(id, placement::place(diagram)?),
        Preview::GraphRoutes(graph) => reply(id, geometry::graph(graph)?),
        Preview::SchemaRoutes(schema) => reply(id, geometry::schema(schema)?),
    })
}
