//! 版 8（1.0.0〜1.0.15）→ 版 9。会話の文体に「指定」を足すため agents を作り直す（schema-v9.sql）。
//! データディレクトリのロックを持った状態で、1つのトランザクションで行う。途中で失敗すれば元の版 8 のまま残る。
use super::identity::{classify, Generation};
use crate::infrastructure::sqlite::schema;
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use std::{path::Path, time::Duration};

pub(super) fn run(path: &Path) -> super::Result<()> {
    let mut db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_URI)?;
    db.busy_timeout(Duration::from_secs(5))?;
    // agents を消して作り直す間に、タグ・スキル・アクターなどが連鎖して消えないよう外部キーを止める。
    // この設定はトランザクションの外でしか変えられない。参照が保たれたことは確定前に foreign_key_check で確かめる。
    db.execute_batch("PRAGMA synchronous=FULL; PRAGMA foreign_keys=OFF; PRAGMA trusted_schema=OFF;")?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if !matches!(classify(&tx)?, Generation::Previous) {
        return Err(super::fail("Expected schema version 8"));
    }
    let before = agent_rows(&tx)?;
    tx.execute_batch(schema::UPGRADE_V9)?;
    tx.pragma_update(None, "user_version", schema::VERSION)?;
    if agent_rows(&tx)? != before {
        return Err(super::fail("Agent rows changed during the upgrade"));
    }
    super::backup::integrity(&tx)?;
    if !matches!(classify(&tx)?, Generation::Current) {
        return Err(super::fail("Upgraded schema mismatch"));
    }
    tx.commit()?;
    Ok(())
}

fn agent_rows(conn: &Connection) -> rusqlite::Result<i64> {
    conn.query_row("SELECT count(*) FROM main.agents", [], |r| r.get(0))
}
