//! 版 8～13 の更新。データディレクトリのロックと単一トランザクション内で行う。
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
    let before = agent_rows(&tx)?;
    let generation = classify(&tx)?;
    match generation {
        Generation::V8 => {
            tx.execute_batch(schema::UPGRADE_V9)?;
            super::agent_permissions::upgrade(&tx)?;
        }
        Generation::V9 => super::agent_permissions::upgrade(&tx)?,
        Generation::V10 | Generation::V11 | Generation::V12 | Generation::V13 => (),
        _ => return Err(super::fail("Expected schema version 8 to 13")),
    }
    if !matches!(generation, Generation::V11 | Generation::V12 | Generation::V13) {
        schema::upgrade_v11(&tx)?;
    }
    if !matches!(generation, Generation::V12 | Generation::V13) {
        schema::upgrade_v12(&tx)?;
    }
    if !matches!(generation, Generation::V13) {
        schema::upgrade_v13(&tx)?;
    }
    schema::upgrade_v14(&tx)?;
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
