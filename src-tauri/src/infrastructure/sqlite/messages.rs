//! 発言のリポジトリ。並びとページングは seq（INTEGER PRIMARY KEY AUTOINCREMENT）。

mod choices;
mod reactions;
mod replies;
mod store;
pub(super) use store::store_message;

use std::sync::Arc;

use guild_application::ports::{MessageFilter, MessageRepository};
use guild_application::AppResult;
use guild_domain::author::{Author, MemberId};
use guild_domain::delegation::Delegation;
use guild_domain::ids::{AgentId, ChannelId, DelegationId, MessageId};
use guild_domain::memory::{Op, Problem, Recall};
use guild_domain::message::{Message, MessageKind, NewMessage};
use rusqlite::{params, params_from_iter, OptionalExtension, Row};

use super::codec::{json_column, parsed_column, storage};
use super::database::Database;

/// read_message が読む列（この順）
const COLUMNS: &str = "seq,id,channel_id,author_id,content,
    (SELECT json_group_array(json_object('id',attachment_id,'name',name,'mediaType',media_type,'size',size_bytes))
     FROM (SELECT * FROM message_attachments WHERE message_id=messages.id ORDER BY position)),
    kind,(SELECT json_group_array(actor_id) FROM
          (SELECT actor_id FROM message_mentions WHERE message_id=messages.id ORDER BY position)),
    reply_to_id,root_id,depth,(SELECT id FROM delegations WHERE source_message_id=messages.id),created_at,skill_usage_json,
    (SELECT json_group_array(json_object('actorId',actor_id,'emoji',emoji,'note',note))
     FROM (SELECT * FROM message_reactions WHERE message_id=messages.id ORDER BY rowid))";

pub struct SqliteMessageRepository {
    db: Arc<Database>,
}

impl SqliteMessageRepository {
    pub fn new(db: Arc<Database>) -> Self {
        Self { db }
    }
}

impl MessageRepository for SqliteMessageRepository {
    fn react(
        &self,
        target: &MessageId,
        actor: &MemberId,
        emoji: Option<&str>,
        note: Option<&str>,
    ) -> AppResult<Option<Message>> {
        reactions::save(&self.db, target, actor, emoji, note)?;
        self.get(target)
    }

    fn publish_with_memory(
        &self,
        message: NewMessage,
        delegation: Option<&Delegation>,
        ops: &[Op],
    ) -> AppResult<(Message, Result<bool, Problem>)> {
        let (seq, result) = self
            .db
            .with(|conn| {
                let mut tx = conn.unchecked_transaction()?;
                let seq = store_message(&tx, &message)?;
                if let Some(delegation) = delegation {
                    super::delegation_rows::insert_rows(&tx, delegation)?;
                }
                let result = super::memory::apply(&mut tx, &message, ops)?;
                tx.commit()?;
                Ok((seq, result))
            })
            .map_err(storage)?;
        Ok((message.into_message(seq), result))
    }

    fn recall(&self, agent: &AgentId, channel: &ChannelId, query: &str, now: i64) -> AppResult<Recall> {
        self.db.with(|db| super::memory::recall(db, agent.as_str(), channel.as_str(), query, now)).map_err(storage)
    }

    fn generated_memory(&self, agent: &AgentId) -> AppResult<String> {
        self.db.with(|db| super::memory::generated(db, agent.as_str())).map_err(storage)
    }

    fn get(&self, id: &MessageId) -> AppResult<Option<Message>> {
        self.db
            .with(|conn| {
                conn.prepare_cached(&format!("SELECT {COLUMNS} FROM messages WHERE id = ?1"))?
                    .query_row(params![id.as_str()], read_message)
                    .optional()
            })
            .map_err(storage)
    }

    fn latest_human_replies(&self, channel: Option<&ChannelId>) -> AppResult<Vec<(AgentId, MessageKind)>> {
        replies::latest_to_human(&self.db, channel)
    }

    fn list(
        &self,
        channel: &ChannelId,
        filter: MessageFilter,
        before_seq: Option<i64>,
        limit: usize,
    ) -> AppResult<Vec<Message>> {
        let limit = i64::try_from(limit).unwrap_or(i64::MAX);
        let sql = format!(
            "SELECT {COLUMNS} FROM messages WHERE channel_id = ?1 AND seq < ?2{} ORDER BY seq DESC LIMIT ?3",
            kind_clause(filter)
        );
        let mut messages: Vec<Message> = self
            .db
            .with(|conn| {
                conn.prepare_cached(&sql)?
                    .query_map(params![channel.as_str(), before_seq.unwrap_or(i64::MAX), limit], read_message)?
                    .collect()
            })
            .map_err(storage)?;
        messages.reverse();
        Ok(messages)
    }

    fn list_choice_activity(
        &self,
        before_seq: Option<i64>,
        legacy_before_ms: i64,
        limit: usize,
    ) -> AppResult<Vec<Message>> {
        choices::list(&self.db, before_seq, legacy_before_ms, limit)
    }

    fn publish_choice_answer(&self, message: NewMessage, question: &MessageId) -> AppResult<Option<(Message, bool)>> {
        choices::publish(&self.db, message, question)
    }

    fn has_system_reply(&self, message: &Message) -> AppResult<bool> {
        replies::has_system(&self.db, message)
    }

    fn list_in_conversations(
        &self,
        channel: &ChannelId,
        roots: &[MessageId],
        filter: MessageFilter,
        limit: usize,
    ) -> AppResult<Vec<Message>> {
        if roots.is_empty() {
            return Ok(Vec::new());
        }
        let placeholders: Vec<String> = (0..roots.len()).map(|index| format!("?{}", index + 2)).collect();
        let sql = format!(
            "SELECT {COLUMNS} FROM messages WHERE channel_id = ?1 AND root_id IN ({}){} ORDER BY seq DESC LIMIT {}",
            placeholders.join(", "),
            kind_clause(filter),
            i64::try_from(limit).unwrap_or(i64::MAX)
        );
        let values: Vec<&str> = std::iter::once(channel.as_str()).chain(roots.iter().map(MessageId::as_str)).collect();
        let mut messages: Vec<Message> = self
            .db
            .with(|conn| conn.prepare(&sql)?.query_map(params_from_iter(values.iter()), read_message)?.collect())
            .map_err(storage)?;
        messages.reverse();
        Ok(messages)
    }
}

/// 種類での絞り込みを WHERE に足す句（値は固定の識別子だけ）
fn kind_clause(filter: MessageFilter) -> String {
    let progress = MessageKind::Progress.as_str();
    match filter {
        MessageFilter::All => String::new(),
        MessageFilter::WithoutProgress => format!(" AND kind <> '{progress}'"),
        MessageFilter::ProgressOnly => format!(" AND kind = '{progress}'"),
    }
}

fn read_message(row: &Row<'_>) -> rusqlite::Result<Message> {
    Ok(Message {
        seq: row.get(0)?,
        id: MessageId::new(row.get::<_, String>(1)?),
        channel_id: ChannelId::new(row.get::<_, String>(2)?),
        author_id: Author::from(row.get::<_, String>(3)?),
        content: row.get(4)?,
        skill_usage: row
            .get::<_, Option<String>>(13)?
            .map(|json| serde_json::from_str(&json))
            .transpose()
            .map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(13, rusqlite::types::Type::Text, Box::new(error))
            })?
            .flatten(),
        attachments: json_column(row, 5)?,
        kind: parsed_column(row, 6, MessageKind::parse)?,
        mentions: json_column(row, 7)?,
        reply_to_id: row.get::<_, Option<String>>(8)?.map(MessageId::new),
        root_id: MessageId::new(row.get::<_, String>(9)?),
        depth: row.get(10)?,
        delegation_id: row.get::<_, Option<String>>(11)?.map(DelegationId::new),
        created_at: row.get(12)?,
        reactions: json_column(row, 14)?,
    })
}
