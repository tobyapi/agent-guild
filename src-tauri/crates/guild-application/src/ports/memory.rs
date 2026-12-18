//! 記憶（刻印・エピソード・黒板）の手帳と整理のポート（実装は SQLite）。
//! 返答に付いた記憶操作の適用と想起は、投稿と同じトランザクションで扱うので MessageRepository にある。

use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::memory::{CardPatch, MemoryCard, NewCard, Problem};

use crate::error::AppResult;

/// 沈降の結果
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MemorySweep {
    /// 氷室へ沈めた件数
    pub sunk: usize,
    /// 期限が切れて消した一時メモの件数
    pub expired: usize,
    /// 全体用の記憶が変わったエージェント（人間向けの書き出しを作り直す）
    pub owners: Vec<AgentId>,
}

impl MemorySweep {
    pub fn changed(&self) -> bool {
        self.sunk + self.expired > 0
    }
}

pub trait MemoryRepository: Send + Sync {
    /// エージェント本人の記憶（黒板は含めない。氷室は含める）。ID の昇順
    fn list(&self, agent: &AgentId) -> AppResult<Vec<MemoryCard>>;
    /// チャンネルの黒板。ID の昇順
    fn board(&self, channel: &ChannelId) -> AppResult<Vec<MemoryCard>>;
    fn get(&self, id: i64) -> AppResult<Option<MemoryCard>>;
    /// 棚卸しの候補: 現役のエピソード（教訓以外）を、長く使っていない順に limit 件まで
    fn stale(&self, agent: &AgentId, channel: &ChannelId, limit: usize) -> AppResult<Vec<MemoryCard>>;
    /// 棚卸しの候補の件数と、そのうちいちばん新しい ID（なければ 0）
    fn stale_mark(&self, agent: &AgentId, channel: &ChannelId) -> AppResult<(usize, i64)>;
    /// 外側が保存の成否、内側が規則（形式・刻印の容量）の成否
    fn insert(&self, card: &NewCard, now: i64) -> AppResult<Result<MemoryCard, Problem>>;
    fn update(&self, id: i64, patch: &CardPatch, now: i64) -> AppResult<Result<MemoryCard, Problem>>;
    /// 消した記憶を返す（なければ None）
    fn delete(&self, id: i64) -> AppResult<Option<MemoryCard>>;
    /// topic を含む本人の記憶をまとめて消し、件数を返す
    fn forget_topic(&self, agent: &AgentId, topic: &str) -> AppResult<usize>;
    /// 保持スコアの下がったエピソードを氷室へ沈め、期限の切れた一時メモを消す
    fn sweep(&self, now: i64) -> AppResult<MemorySweep>;
}
