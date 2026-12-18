//! 試験用の記憶の手帳（SQLite の代わり）。刻印の容量・黒板の巻き取り・沈降の計算は SQLite 側の試験で確かめる。
use guild_application::ports::{MemoryRepository, MemorySweep};
use guild_application::AppResult;
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::memory::{valid_body, CardPatch, CardScope, Class, Kind, MemoryCard, NewCard, Problem};

use super::store::MemoryStore;

fn stale(card: &MemoryCard, agent: &AgentId, channel: &ChannelId) -> bool {
    card.agent_id.as_ref() == Some(agent)
        && card.kind == Kind::Episode
        && card.archived_at.is_none()
        && card.class != Class::Lesson
        && card.channel_id.as_ref().is_none_or(|id| id == channel)
}

impl MemoryRepository for MemoryStore {
    fn list(&self, agent: &AgentId) -> AppResult<Vec<MemoryCard>> {
        let cards = self.memory.lock();
        Ok(cards.iter().filter(|c| c.agent_id.as_ref() == Some(agent) && c.kind != Kind::Board).cloned().collect())
    }
    fn board(&self, channel: &ChannelId) -> AppResult<Vec<MemoryCard>> {
        let cards = self.memory.lock();
        Ok(cards.iter().filter(|c| c.kind == Kind::Board && c.channel_id.as_ref() == Some(channel)).cloned().collect())
    }
    fn get(&self, id: i64) -> AppResult<Option<MemoryCard>> {
        Ok(self.memory.lock().iter().find(|card| card.id == id).cloned())
    }
    fn stale(&self, agent: &AgentId, channel: &ChannelId, limit: usize) -> AppResult<Vec<MemoryCard>> {
        Ok(self.memory.lock().iter().filter(|card| stale(card, agent, channel)).take(limit).cloned().collect())
    }
    fn stale_mark(&self, agent: &AgentId, channel: &ChannelId) -> AppResult<(usize, i64)> {
        let cards = self.memory.lock();
        let ids: Vec<i64> = cards.iter().filter(|card| stale(card, agent, channel)).map(|card| card.id).collect();
        Ok((ids.len(), ids.into_iter().max().unwrap_or(0)))
    }
    fn insert(&self, card: &NewCard, now: i64) -> AppResult<Result<MemoryCard, Problem>> {
        if !valid_body(&card.body) || !(1..=5).contains(&card.importance) {
            return Ok(Err(Problem::Format));
        }
        let mut cards = self.memory.lock();
        let saved = MemoryCard {
            id: cards.iter().map(|c| c.id).max().unwrap_or(0) + 1,
            agent_id: card.agent_id.clone(),
            channel_id: card.channel_id.clone(),
            kind: card.kind,
            class: card.class,
            importance: card.importance,
            body: card.body.clone(),
            chars: card.body.chars().count() as u32,
            created_at: now,
            recall_count: 0,
            last_recalled_at: None,
            archived_at: None,
        };
        cards.push(saved.clone());
        Ok(Ok(saved))
    }
    fn update(&self, id: i64, patch: &CardPatch, now: i64) -> AppResult<Result<MemoryCard, Problem>> {
        let mut cards = self.memory.lock();
        let Some(card) = cards.iter_mut().find(|card| card.id == id) else {
            return Ok(Err(Problem::Missing));
        };
        if patch.body.as_deref().is_some_and(|body| !valid_body(body)) {
            return Ok(Err(Problem::Format));
        }
        card.body = patch.body.clone().unwrap_or_else(|| card.body.clone());
        card.kind = patch.kind.unwrap_or(card.kind);
        card.class = patch.class.unwrap_or(card.class);
        card.importance = patch.importance.unwrap_or(card.importance);
        match &patch.scope {
            Some(CardScope::Global) => card.channel_id = None,
            Some(CardScope::Channel { channel_id }) => card.channel_id = Some(channel_id.clone()),
            None => (),
        }
        if let Some(archived) = patch.archived {
            card.archived_at = archived.then_some(now);
        }
        Ok(Ok(card.clone()))
    }
    fn delete(&self, id: i64) -> AppResult<Option<MemoryCard>> {
        let mut cards = self.memory.lock();
        let found = cards.iter().position(|card| card.id == id);
        Ok(found.map(|index| cards.remove(index)))
    }
    fn forget_topic(&self, agent: &AgentId, topic: &str) -> AppResult<usize> {
        let mut cards = self.memory.lock();
        let before = cards.len();
        cards.retain(|c| c.agent_id.as_ref() != Some(agent) || c.kind == Kind::Board || !c.body.contains(topic));
        Ok(before - cards.len())
    }
    fn sweep(&self, _now: i64) -> AppResult<MemorySweep> {
        Ok(std::mem::take(&mut *self.next_sweep.lock()))
    }
}
