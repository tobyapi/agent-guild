//! 忘却の沈降（0トークン）: 保持スコアが下がったエピソードを氷室へ沈め、期限の切れた一時メモを消す。

use std::collections::BTreeSet;

use guild_application::ports::MemorySweep;
use guild_domain::ids::AgentId;
use guild_domain::memory::{expired, sunk, Class};
use rusqlite::{params_from_iter, Connection};

fn run(db: &Connection, sql: &str, first: Option<i64>, ids: &[i64]) -> rusqlite::Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let sql = sql.replace("{ids}", &vec!["?"; ids.len()].join(","));
    db.execute(&sql, params_from_iter(first.into_iter().chain(ids.iter().copied()))).map(|_| ())
}

pub(super) fn sweep(db: &Connection, now: i64) -> rusqlite::Result<MemorySweep> {
    let (mut sink, mut drop, mut owners) = (Vec::new(), Vec::new(), BTreeSet::new());
    {
        let mut stmt = db.prepare(
            "SELECT id,agent_id,channel_id IS NULL,class,importance,recall_count,coalesce(last_recalled_at,created_at),
                    archived_at IS NOT NULL
             FROM memory_cards WHERE kind='episode'",
        )?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let class = Class::parse(&row.get::<_, String>(3)?).unwrap_or_default();
            let idle = now.saturating_sub(row.get(6)?);
            let archived: bool = row.get(7)?;
            let target = if expired(class, idle) {
                &mut drop
            } else if !archived && sunk(row.get(4)?, row.get(5)?, class, idle) {
                &mut sink
            } else {
                continue;
            };
            target.push(row.get::<_, i64>(0)?);
            // 全体用の記憶が変わったら、人間向けの書き出しを作り直す
            if let (Some(owner), true) = (row.get::<_, Option<String>>(1)?, row.get::<_, bool>(2)?) {
                owners.insert(owner);
            }
        }
    }
    let tx = db.unchecked_transaction()?;
    run(&tx, "UPDATE memory_cards SET archived_at=? WHERE id IN ({ids})", Some(now), &sink)?;
    run(&tx, "DELETE FROM memory_cards WHERE id IN ({ids})", None, &drop)?;
    tx.commit()?;
    Ok(MemorySweep { sunk: sink.len(), expired: drop.len(), owners: owners.into_iter().map(AgentId::new).collect() })
}
