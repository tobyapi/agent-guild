//! 人間の発言に直接返した記録（メンションなしの発言に答える 1 人を選ぶ手がかり）。

use guild_application::AppResult;
use guild_domain::author::{Author, HUMAN_ID};
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::message::MessageKind;
use rusqlite::params;

use super::super::codec::{parsed_column, storage};
use super::super::database::Database;

/// 返信先の作者が人間の kind=chat / kind=error の発言の、エージェントごとの最新 1 件（新しい順）。channel が None なら全チャンネル
pub(super) fn latest_to_human(db: &Database, channel: Option<&ChannelId>) -> AppResult<Vec<(AgentId, MessageKind)>> {
    // SQLite では MAX() と一緒に選んだ列は、その最大の行の値になる
    let sql = format!(
        "SELECT m.author_id, m.kind, MAX(m.seq) AS latest FROM messages m
         JOIN messages t ON t.id = m.reply_to_id
         WHERE t.author_id = '{HUMAN_ID}' AND m.kind IN ('{chat}', '{error}') AND (?1 IS NULL OR m.channel_id = ?1)
         GROUP BY m.author_id ORDER BY latest DESC",
        chat = MessageKind::Chat.as_str(),
        error = MessageKind::Error.as_str(),
    );
    let rows: Vec<(String, MessageKind)> = db
        .with(|conn| {
            conn.prepare_cached(&sql)?
                .query_map(params![channel.map(ChannelId::as_str)], |row| {
                    Ok((row.get::<_, String>(0)?, parsed_column(row, 1, MessageKind::parse)?))
                })?
                .collect()
        })
        .map_err(storage)?;
    Ok(rows
        .into_iter()
        .filter_map(|(author, kind)| Author::from(author).agent_id().cloned().map(|agent| (agent, kind)))
        .collect())
}
