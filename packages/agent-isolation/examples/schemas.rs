use agent_isolation::contract::{PolicyV1, Request, Response};
use schemars::schema_for;
use std::{fs, io, path::Path};

fn main() -> io::Result<()> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("schema");
    for (name, schema) in [
        ("policy-v1", schema_for!(PolicyV1)),
        ("request-v1", schema_for!(Request)),
        ("response-v1", schema_for!(Response)),
    ] {
        fs::write(
            dir.join(format!("{name}.json")),
            format!("{}\n", serde_json::to_string_pretty(&schema)?),
        )?;
    }
    Ok(())
}
