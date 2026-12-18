//! 表情の差分（agent_expressions）。通常の表情はアバターそのものなので持たない。

use std::sync::Arc;

use guild_application::ports::ExpressionRepository;
use guild_application::AppResult;
use guild_domain::agent::{AgentExpressions, ExpressionSlot};
use guild_domain::ids::AgentId;
use rusqlite::params;

use super::codec::storage;
use super::database::Database;

pub struct SqliteExpressionRepository {
    db: Arc<Database>,
}

impl SqliteExpressionRepository {
    pub fn new(db: Arc<Database>) -> Self {
        Self { db }
    }
}

impl ExpressionRepository for SqliteExpressionRepository {
    fn list(&self, agent: &AgentId) -> AppResult<AgentExpressions> {
        let rows: Vec<(String, String)> = self
            .db
            .with(|conn| {
                conn.prepare_cached("SELECT slot,image FROM agent_expressions WHERE agent_id=?1")?
                    .query_map(params![agent.as_str()], |row| Ok((row.get(0)?, row.get(1)?)))?
                    .collect()
            })
            .map_err(storage)?;
        Ok(rows.into_iter().filter_map(|(slot, image)| Some((ExpressionSlot::parse(&slot)?, image))).collect())
    }

    fn set(&self, agent: &AgentId, slot: ExpressionSlot, image: Option<&str>) -> AppResult<()> {
        self.db
            .with(|conn| match image {
                Some(image) => conn.execute(
                    "INSERT INTO agent_expressions (agent_id,slot,image) VALUES (?1,?2,?3)
                     ON CONFLICT(agent_id,slot) DO UPDATE SET image=excluded.image",
                    params![agent.as_str(), slot.as_str(), image],
                ),
                None => conn.execute(
                    "DELETE FROM agent_expressions WHERE agent_id=?1 AND slot=?2",
                    params![agent.as_str(), slot.as_str()],
                ),
            })
            .map(|_| ())
            .map_err(storage)
    }

    fn replace(&self, agent: &AgentId, expressions: &AgentExpressions) -> AppResult<()> {
        self.db
            .with(|conn| {
                let tx = conn.unchecked_transaction()?;
                tx.execute("DELETE FROM agent_expressions WHERE agent_id=?1", params![agent.as_str()])?;
                for (slot, image) in expressions {
                    tx.execute(
                        "INSERT INTO agent_expressions (agent_id,slot,image) VALUES (?1,?2,?3)",
                        params![agent.as_str(), slot.as_str(), image],
                    )?;
                }
                tx.commit()
            })
            .map_err(storage)
    }
}
