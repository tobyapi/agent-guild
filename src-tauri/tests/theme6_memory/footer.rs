//! Frozen comparison harness. Decode with the same entry point as the host.
pub use guild_domain::memory::{Kind, Op, Scope};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum Error {
    #[error("ambiguous final reply or invalid memory-ops")]
    Invalid,
    #[error("unknown or inaccessible memory")]
    Missing,
    #[error("core budget would be exceeded")]
    Full,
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
