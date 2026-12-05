//! 候補の取得と、選択での回答を重複なく保存する処理。
use guild_application::AppResult;
use guild_domain::ids::MessageId;
use guild_domain::message::{Message, NewMessage};
use rusqlite::{params, OptionalExtension, Transaction, TransactionBehavior};

use super::{read_message, storage, store_message, Database, COLUMNS};

pub(super) fn list(
    db: &Database,
    before_seq: Option<i64>,
    legacy_before_ms: i64,
    limit: usize,
) -> AppResult<Vec<Message>> {
    let sql = format!(
        "SELECT {COLUMNS} FROM messages WHERE seq < ?1 AND (
                (kind = 'chat' AND author_id NOT IN ('me', 'system') AND instr(lower(content), 'a2ui') > 0)
                OR (author_id = 'me' AND (reply_to_id IS NOT NULL OR created_at < ?2))
            ) ORDER BY seq DESC LIMIT ?3"
    );
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let mut messages: Vec<Message> = db
        .with(|conn| {
            conn.prepare(&sql)?
                .query_map(params![before_seq.unwrap_or(i64::MAX), legacy_before_ms, limit], read_message)?
                .collect()
        })
        .map_err(storage)?;
    messages.reverse();
    Ok(messages)
}

pub(super) fn publish(db: &Database, message: NewMessage, question: &MessageId) -> AppResult<Option<(Message, bool)>> {
    db.with(|conn| {
            let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
            let args = params![message.channel_id.as_str(), question.as_str()];
            let existing = tx.query_row(
                &format!("SELECT {COLUMNS} FROM messages WHERE channel_id=?1 AND reply_to_id=?2 AND author_id='me' ORDER BY seq LIMIT 1"),
                args, read_message,
            ).optional()?;
            if let Some(existing) = existing {
                return Ok(Some((existing, false)));
            }
            let eligible: bool = tx.query_row(
                "SELECT EXISTS (
                    SELECT 1 FROM messages q JOIN agents a ON a.id=q.author_id
                    JOIN channel_members m ON m.channel_id=q.channel_id AND m.actor_id=q.author_id
                    JOIN channels c ON c.id=q.channel_id
                    WHERE q.channel_id=?1 AND q.id=?2 AND a.deleted_at IS NULL
                      AND q.seq > COALESCE(c.history_after_seq, 0)
                )",
                args, |row| row.get(0),
            )?;
            if !eligible {
                return Ok(None);
            }
            let seq = store_message(&tx, &message)?;
            tx.commit()?;
            Ok(Some((message.into_message(seq), true)))
        }).map_err(storage)
}
