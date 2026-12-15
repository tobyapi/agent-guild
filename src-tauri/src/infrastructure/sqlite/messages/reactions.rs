use super::{storage, Database};
use guild_application::AppResult;
use guild_domain::ids::{AgentId, MessageId};
use rusqlite::params;

pub(super) fn save(
    db: &Database,
    target: &MessageId,
    actor: &AgentId,
    emoji: &str,
    note: Option<&str>,
) -> AppResult<()> {
    db.with(|conn| {
        conn.execute(
            "INSERT INTO message_reactions (message_id,actor_id,emoji,note)
                 SELECT id,?2,?3,?4 FROM messages WHERE id=?1
                 ON CONFLICT(message_id,actor_id) DO UPDATE SET emoji=excluded.emoji,note=excluded.note",
            params![target.as_str(), actor.as_str(), emoji, note],
        )?;
        Ok(())
    })
    .map_err(storage)
}
