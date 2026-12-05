use guild_application::AppResult;
use guild_domain::author::Author;
use guild_domain::ids::MessageId;
use guild_domain::message::{Message, MessageKind, NewMessage};

use super::store::MemoryStore;

pub(super) fn list(
    store: &MemoryStore,
    before_seq: Option<i64>,
    legacy_before_ms: i64,
    limit: usize,
) -> AppResult<Vec<Message>> {
    let messages = store.messages.lock();
    let mut matching: Vec<Message> = messages
        .iter()
        .rev()
        .filter(|m| before_seq.is_none_or(|before| m.seq < before))
        .filter(|m| match m.author_id {
            Author::Human => m.reply_to_id.is_some() || m.created_at < legacy_before_ms,
            Author::Agent(_) => m.kind == MessageKind::Chat && m.content.to_ascii_lowercase().contains("a2ui"),
            Author::System => false,
        })
        .take(limit)
        .cloned()
        .collect();
    matching.reverse();
    Ok(matching)
}

pub(super) fn publish(
    store: &MemoryStore,
    message: NewMessage,
    question: &MessageId,
) -> AppResult<Option<(Message, bool)>> {
    let mut messages = store.messages.lock();
    if let Some(existing) = messages.iter().find(|m| {
        m.author_id == Author::Human && m.channel_id == message.channel_id && m.reply_to_id.as_ref() == Some(question)
    }) {
        return Ok(Some((existing.clone(), false)));
    }
    let seq = messages.iter().map(|m| m.seq).max().unwrap_or(0) + 1;
    let message = message.into_message(seq);
    messages.push(message.clone());
    Ok(Some((message, true)))
}
