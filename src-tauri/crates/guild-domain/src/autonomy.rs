//! 自発活動の判定（design.md §10）。

use serde::{Deserialize, Serialize};

use super::agent::Agent;
use super::author::MemberId;
use super::channel::Channel;
use super::ids::AgentId;

const MS_PER_MINUTE: i64 = 60_000;
const JITTER_SECONDS: u32 = 60;
/// 起動してから自発活動を始めるまでの猶予
const STARTUP_GRACE_MS: i64 = 60_000;
/// 記憶の棚卸しで1回に見せる記憶の件数
pub const CONSOLIDATION_BATCH: usize = 10;
/// これより少なければ棚卸しをしない（まとめるほど溜まっていない）
pub const CONSOLIDATION_MIN: usize = 4;

/// 自発活動で何をするか（TS の AutonomyMode）
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AutonomyMode {
    /// 最近の会話を見て、必要なら動く
    #[default]
    Activity,
    /// 記憶の棚卸し（夢見整理）: 古い断片メモをまとめ直す
    Consolidate,
}

impl AutonomyMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Activity => "activity",
            Self::Consolidate => "consolidate",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        [Self::Activity, Self::Consolidate].into_iter().find(|mode| mode.as_str() == value)
    }
}

/// 期限が来ているか: 自発活動が有効な（削除されていない）エージェントについて、
/// `now >= 前回（lastAutonomousAt。なければアプリの起動時刻） + 間隔 + 揺らぎ`。前回は保存してあるので、再起動しても
/// 予定は変わらない。ただし起動の直後（STARTUP_GRACE + 揺らぎまで）は、バックエンドの準備を待って動かさない
pub fn is_autonomy_due(agent: &Agent, now_ms: i64, app_started_at: i64) -> bool {
    if !agent.is_active() || !agent.behavior().autonomy_enabled {
        return false;
    }
    let jitter = jitter_ms(&agent.id);
    let base = agent.last_autonomous_at.unwrap_or(app_started_at);
    let interval = i64::from(agent.autonomy_interval_min) * MS_PER_MINUTE;
    now_ms >= (base + interval + jitter).max(app_started_at + STARTUP_GRACE_MS + jitter)
}

/// エージェント ID から決まる 0〜59 秒の揺らぎ（同じ間隔のエージェントが一斉に動かないように）
pub fn jitter_ms(id: &AgentId) -> i64 {
    let hash = id.as_str().bytes().fold(0_u32, |hash, byte| hash.wrapping_mul(31).wrapping_add(u32::from(byte)));
    i64::from(hash % JITTER_SECONDS) * 1000
}

/// 投稿先: autonomyChannelId（存在してメンバーなら）→ 参加している最初のチャンネル → なし
pub fn autonomy_channel<'a>(agent: &Agent, channels: &'a [Channel]) -> Option<&'a Channel> {
    let member = MemberId::Agent(agent.id.clone());
    let preferred = agent
        .autonomy_channel_id
        .as_ref()
        .and_then(|id| channels.iter().find(|c| &c.id == id && c.has_member(&member)));
    preferred.or_else(|| channels.iter().find(|c| c.has_member(&member)))
}
