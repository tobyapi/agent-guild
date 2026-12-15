//! Frozen comparison and end-to-end host tests. Only synthetic replies and isolated SQLite.
mod host;
mod retrieval;
#[allow(dead_code, unused_imports)]
#[path = "../../crates/guild-application/tests/app/support/mod.rs"]
mod support;

use rusqlite::Connection;

#[test]
fn bundled_fts5_supports_both_tokenizers() -> rusqlite::Result<()> {
    let db = Connection::open_in_memory()?;
    let enabled: bool = db.query_row("SELECT sqlite_compileoption_used('ENABLE_FTS5')", [], |r| r.get(0))?;
    assert!(enabled);
    for tokenizer in ["unicode61", "trigram"] {
        db.execute_batch(&format!(
            "CREATE VIRTUAL TABLE probe USING fts5(note, tokenize='{tokenizer}');
             INSERT INTO probe VALUES ('probe');"
        ))?;
        let score: f64 = db.query_row("SELECT bm25(probe) FROM probe WHERE probe MATCH 'probe'", [], |r| r.get(0))?;
        assert!(score < 0.0);
        println!("SQLite {} ENABLE_FTS5={enabled} tokenizer={tokenizer} bm25={score}", rusqlite::version());
        db.execute_batch("DROP TABLE probe")?;
    }
    Ok(())
}

mod comparison;
mod footer;
mod protocol;
mod recall;
mod scenario;
mod store;
