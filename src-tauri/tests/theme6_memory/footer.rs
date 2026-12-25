//! Frozen comparison harness. Decode with the same entry point as the host.
pub use guild_domain::memory::{Kind, Op, Scope};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum Error {
    #[error("ambiguous final reply or invalid memory-ops")]
    Invalid,
    #[error(transparent)]
    Sql(#[from] rusqlite::Error),
}

pub type Result<T> = std::result::Result<T, Error>;

pub fn extract(raw: &str, name: &str) -> Result<(String, Vec<Op>)> {
    use guild_domain::conversation::reply::{parse_output, Reply};
    let parsed = parse_output(raw, name);
    let ops = parsed.memory_ops.operations().map_err(|_| Error::Invalid)?;
    let body = match parsed.reply {
        Reply::Post(body) => body,
        _ => String::new(),
    };
    Ok((body, ops))
}

/// memory-ops の ADD 1件（host の試験が返答に埋め込む）
pub fn add(scope: &str, kind: &str, importance: u8, body: &str) -> serde_json::Value {
    serde_json::json!({"op":"ADD","scope":scope,"kind":kind,"importance":importance,"body":body})
}
