//! 記憶（刻印・エピソード・黒板）の保存。エージェントの記憶操作（ops）・想起（recall）・手帳（ledger）・沈降（sweep）。
mod ledger;
mod ops;
mod recall;
mod sweep;
mod terms;

pub(super) use ops::{apply, generated};
pub(super) use recall::recall;

use std::sync::Arc;

use guild_application::ports::{MemoryRepository, MemorySweep};
use guild_application::AppResult;
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::memory::{CardPatch, MemoryCard, NewCard, Problem};

use super::codec::storage;
use super::database::Database;

pub struct SqliteMemoryRepository {
    db: Arc<Database>,
}

impl SqliteMemoryRepository {
    pub fn new(db: Arc<Database>) -> Self {
        Self { db }
    }
}

impl MemoryRepository for SqliteMemoryRepository {
    fn list(&self, agent: &AgentId) -> AppResult<Vec<MemoryCard>> {
        self.db.with(|db| ledger::list(db, agent.as_str())).map_err(storage)
    }

    fn board(&self, channel: &ChannelId) -> AppResult<Vec<MemoryCard>> {
        self.db.with(|db| ledger::board(db, channel.as_str())).map_err(storage)
    }

    fn get(&self, id: i64) -> AppResult<Option<MemoryCard>> {
        self.db.with(|db| ledger::get(db, id)).map_err(storage)
    }

    fn stale(&self, agent: &AgentId, channel: &ChannelId, limit: usize) -> AppResult<Vec<MemoryCard>> {
        self.db.with(|db| ledger::stale(db, agent.as_str(), channel.as_str(), limit)).map_err(storage)
    }

    fn stale_mark(&self, agent: &AgentId, channel: &ChannelId) -> AppResult<(usize, i64)> {
        self.db.with(|db| ledger::stale_mark(db, agent.as_str(), channel.as_str())).map_err(storage)
    }

    fn insert(&self, card: &NewCard, now: i64) -> AppResult<Result<MemoryCard, Problem>> {
        self.db.with(|db| ledger::insert(db, card, now)).map_err(storage)
    }

    fn update(&self, id: i64, patch: &CardPatch, now: i64) -> AppResult<Result<MemoryCard, Problem>> {
        self.db.with(|db| ledger::update(db, id, patch, now)).map_err(storage)
    }

    fn delete(&self, id: i64) -> AppResult<Option<MemoryCard>> {
        self.db.with(|db| ledger::delete(db, id)).map_err(storage)
    }

    fn forget_topic(&self, agent: &AgentId, topic: &str) -> AppResult<usize> {
        self.db.with(|db| ledger::forget_topic(db, agent.as_str(), topic)).map_err(storage)
    }

    fn sweep(&self, now: i64) -> AppResult<MemorySweep> {
        self.db.with(|db| sweep::sweep(db, now)).map_err(storage)
    }
}
