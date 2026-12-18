//! 記憶の手帳（人間が見て直す画面）に出す形。

use serde::{Deserialize, Serialize};

use super::{Class, Kind};
use crate::ids::{AgentId, ChannelId};

/// 記憶の1件（TS の MemoryCard）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryCard {
    pub id: i64,
    /// 持ち主。黒板に人間が書いたものは None
    pub agent_id: Option<AgentId>,
    /// None は全チャンネル共通
    pub channel_id: Option<ChannelId>,
    pub kind: Kind,
    pub class: Class,
    pub importance: u8,
    pub body: String,
    /// プロンプトに入るときの字数（ID と区切りを含む）
    pub chars: u32,
    pub created_at: i64,
    pub recall_count: u32,
    pub last_recalled_at: Option<i64>,
    /// 氷室に沈んだ時刻（None は現役）
    pub archived_at: Option<i64>,
}

/// 手帳から足す記憶（TS の MemoryCardInput）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCard {
    /// 持ち主。黒板なら None（人間が書いた）
    #[serde(default)]
    pub agent_id: Option<AgentId>,
    #[serde(default)]
    pub channel_id: Option<ChannelId>,
    pub kind: Kind,
    #[serde(default)]
    pub class: Class,
    pub importance: u8,
    pub body: String,
}

/// 記憶の範囲の変更先
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum CardScope {
    Global,
    #[serde(rename_all = "camelCase")]
    Channel {
        channel_id: ChannelId,
    },
}

/// 手帳からの変更。指定した項目だけを変える（TS の MemoryCardPatch）
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CardPatch {
    pub body: Option<String>,
    /// 刻印への昇格（core）・解除（episode）
    pub kind: Option<Kind>,
    pub class: Option<Class>,
    pub importance: Option<u8>,
    pub scope: Option<CardScope>,
    /// true で氷室へ送り、false で戻す
    pub archived: Option<bool>,
}

/// エージェント1人の記憶の一覧と、プロンプトに入る量の目安（TS の MemoryLedger）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryLedger {
    pub cards: Vec<MemoryCard>,
    pub core_limit: usize,
    pub episode_limit: usize,
    pub board_limit: usize,
    /// MEMORY.md の字数（プロンプトに入るのは末尾 memory_file_limit 字まで）
    pub memory_file_chars: usize,
    pub memory_file_limit: usize,
}

/// memory-changed イベントのペイロード（agent_id はその持ち主、channel_id は黒板が変わったチャンネル。
/// どちらも None は全体の整理）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryChanged {
    pub agent_id: Option<AgentId>,
    pub channel_id: Option<ChannelId>,
}
