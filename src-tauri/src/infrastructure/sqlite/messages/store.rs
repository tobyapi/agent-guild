use super::super::codec::to_json;
use guild_domain::ids::MessageId;
use guild_domain::message::NewMessage;
use rusqlite::{params, Connection};

pub(in crate::infrastructure::sqlite) fn store_message(conn: &Connection, m: &NewMessage) -> rusqlite::Result<i64> {
    let reply = m.reply_to_id.as_ref().map(MessageId::as_str);
    let inserted = conn.execute(
        "INSERT INTO messages
        (id,channel_id,author_id,content,kind,reply_to_id,root_id,depth,created_at,skill_usage_json)
        SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10
        WHERE (?6 IS NULL OR EXISTS (SELECT 1 FROM messages WHERE id=?6 AND channel_id=?2))
        AND (?7=?1 OR EXISTS (SELECT 1 FROM messages WHERE id=?7 AND channel_id=?2))",
        params![
            m.id.as_str(),
            m.channel_id.as_str(),
            m.author_id.as_str(),
            m.content,
            m.kind.as_str(),
            reply,
            m.root_id.as_str(),
            m.depth,
            m.created_at,
            m.skill_usage.as_ref().map(to_json).transpose()?
        ],
    )?;
    if inserted != 1 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    let seq = conn.last_insert_rowid();
    for (position, a) in (0_i64..).zip(m.attachments.iter()) {
        conn.execute(
            "INSERT INTO message_attachments (message_id,position,attachment_id,name,media_type,size_bytes)
            VALUES (?1,?2,?3,?4,?5,?6)",
            params![
                m.id.as_str(),
                position,
                a.id.as_str(),
                a.name,
                a.media_type,
                i64::try_from(a.size).map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?
            ],
        )?;
    }
    for (position, agent) in (0_i64..).zip(m.mentions.iter()) {
        conn.execute(
            "INSERT INTO message_mentions (message_id,position,actor_id) VALUES (?1,?2,?3)",
            params![m.id.as_str(), position, agent.as_str()],
        )?;
    }
    Ok(seq)
}
