//! 試験用の発言・相槌。記憶の保存を伴う試験には SQLite を使う。
use guild_application::ports::{MessageFilter, MessageRepository};
use guild_application::AppResult;
use guild_domain::author::{Author, MemberId};
use guild_domain::delegation::Delegation;
use guild_domain::ids::{AgentId, ChannelId, MessageId};
use guild_domain::memory::{Op, Problem, Recall};
use guild_domain::message::{Message, MessageKind, NewMessage};

use super::super::{
    choice_records,
    store::{MemoryStore, Reaction},
};

impl MessageRepository for MemoryStore {
    fn react(
        &self,
        target: &MessageId,
        actor: &MemberId,
        emoji: Option<&str>,
        note: Option<&str>,
    ) -> AppResult<Option<Message>> {
        let mut messages = self.messages.lock();
        let Some(message) = messages.iter_mut().find(|message| &message.id == target) else { return Ok(None) };
        let mut rows = self.reactions.lock();
        rows.retain(|r| &r.target != target || &r.actor != actor);
        message.reactions.retain(|reaction| &reaction.actor_id != actor);
        if let Some(emoji) = emoji {
            let note = note.map(str::to_owned);
            rows.push(Reaction {
                target: target.clone(),
                actor: actor.clone(),
                emoji: emoji.into(),
                note: note.clone(),
            });
            message.reactions.push(guild_domain::message::Reaction {
                actor_id: actor.clone(),
                emoji: emoji.into(),
                note,
            });
        }
        Ok(Some(message.clone()))
    }
    fn publish_with_memory(
        &self,
        message: NewMessage,
        delegation: Option<&Delegation>,
        ops: &[Op],
    ) -> AppResult<(Message, Result<bool, Problem>)> {
        if message.kind == guild_domain::message::MessageKind::Progress
            && std::mem::take(&mut *self.reject_next_progress.lock())
        {
            return Err(guild_application::AppError::Storage("injected failure".into()));
        }
        let mut messages = self.messages.lock();
        let seq = messages.iter().map(|m| m.seq).max().unwrap_or(0) + 1;
        let message = message.into_message(seq);
        if let Some(delegation) = delegation {
            self.delegations.lock().push(delegation.clone());
        }
        messages.push(message.clone());
        Ok((message, if ops.is_empty() { Ok(false) } else { Err(Problem::Storage) }))
    }
    fn recall(&self, _: &AgentId, _: &ChannelId, _: &str, _: i64) -> AppResult<Recall> {
        Ok(Recall::default())
    }
    fn generated_memory(&self, _: &AgentId) -> AppResult<String> {
        Ok(String::new())
    }
    fn get(&self, id: &MessageId) -> AppResult<Option<Message>> {
        Ok(self.messages.lock().iter().find(|m| &m.id == id).cloned())
    }
    fn latest_human_replies(&self, channel: Option<&ChannelId>) -> AppResult<Vec<(AgentId, MessageKind)>> {
        let messages = self.messages.lock();
        let to_human = |message: &Message| {
            let target = message.reply_to_id.as_ref()?;
            messages.iter().find(|m| &m.id == target).filter(|m| m.author_id == Author::Human).map(|_| ())
        };
        let mut rows: Vec<&Message> = messages
            .iter()
            .filter(|m| channel.is_none_or(|channel| &m.channel_id == channel))
            .filter(|m| matches!(m.kind, MessageKind::Chat | MessageKind::Error) && to_human(m).is_some())
            .collect();
        rows.sort_by_key(|m| std::cmp::Reverse(m.seq));
        let mut latest: Vec<(AgentId, MessageKind)> = Vec::new();
        for message in rows {
            let Some(agent) = message.author_id.agent_id() else { continue };
            if !latest.iter().any(|(seen, _)| seen == agent) {
                latest.push((agent.clone(), message.kind));
            }
        }
        Ok(latest)
    }
    fn list(
        &self,
        channel: &ChannelId,
        filter: MessageFilter,
        before_seq: Option<i64>,
        limit: usize,
    ) -> AppResult<Vec<Message>> {
        let messages = self.messages.lock();
        let matching: Vec<Message> = messages
            .iter()
            .filter(|m| &m.channel_id == channel && filter.matches(m.kind))
            .filter(|m| before_seq.is_none_or(|before| m.seq < before))
            .cloned()
            .collect();
        Ok(matching[matching.len().saturating_sub(limit)..].to_vec())
    }
    fn list_choice_activity(
        &self,
        before_seq: Option<i64>,
        legacy_before_ms: i64,
        limit: usize,
    ) -> AppResult<Vec<Message>> {
        choice_records::list(self, before_seq, legacy_before_ms, limit)
    }

    fn publish_choice_answer(&self, message: NewMessage, question: &MessageId) -> AppResult<Option<(Message, bool)>> {
        choice_records::publish(self, message, question)
    }

    fn has_system_reply(&self, message: &Message) -> AppResult<bool> {
        let messages = self.messages.lock();
        Ok(messages.iter().any(|m| m.author_id == Author::System && m.reply_to_id.as_ref() == Some(&message.id)))
    }

    fn list_in_conversations(
        &self,
        channel: &ChannelId,
        roots: &[MessageId],
        filter: MessageFilter,
        limit: usize,
    ) -> AppResult<Vec<Message>> {
        let messages = self.messages.lock();
        let matching: Vec<Message> = messages
            .iter()
            .filter(|m| &m.channel_id == channel && roots.contains(&m.root_id) && filter.matches(m.kind))
            .cloned()
            .collect();
        Ok(matching[matching.len().saturating_sub(limit)..].to_vec())
    }
}
