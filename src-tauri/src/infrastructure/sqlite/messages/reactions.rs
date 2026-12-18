//! 発言への相槌（エージェントの [PASS:react=…] と、人間のリアクション）。1人につき1つ。
use super::{storage, Database};
use guild_application::AppResult;
use guild_domain::author::MemberId;
use guild_domain::ids::MessageId;
use rusqlite::params;

/// emoji が None なら外す
pub(super) fn save(
    db: &Database,
    target: &MessageId,
    actor: &MemberId,
    emoji: Option<&str>,
    note: Option<&str>,
) -> AppResult<()> {
    db.with(|conn| {
        match emoji {
            Some(emoji) => conn.execute(
                "INSERT INTO message_reactions (message_id,actor_id,emoji,note)
                 SELECT id,?2,?3,?4 FROM messages WHERE id=?1
                 ON CONFLICT(message_id,actor_id) DO UPDATE SET emoji=excluded.emoji,note=excluded.note",
                params![target.as_str(), actor.as_str(), emoji, note],
            )?,
            None => conn.execute(
                "DELETE FROM message_reactions WHERE message_id=?1 AND actor_id=?2",
                params![target.as_str(), actor.as_str()],
            )?,
        };
        Ok(())
    })
    .map_err(storage)
}
