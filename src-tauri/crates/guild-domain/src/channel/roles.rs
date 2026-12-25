//! チャンネルでの役割の割り当て（DB 版14 の channel_roles の1行）。
//! 行がないエージェントは、本人の既定（agents 表の値と先頭タグの通知）でふるまう（Agent::behavior_in）。

use serde::{Deserialize, Serialize};

use crate::agent::UnmentionedPolicy;
use crate::ids::AgentId;

/// あるエージェントの、あるチャンネルでの役割とスイッチ（TS の ChannelRole）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelRole {
    pub agent_id: AgentId,
    /// 役割カードの名前（"role-manager" など）。段1 の版で入った役割表の id（"manager" など）も読み替える。None は役割なし
    pub role: Option<String>,
    /// メンションのない人間の発言への反応
    pub unmentioned: UnmentionedPolicy,
    /// 「相談のしかた」の相談相手の一覧に載る
    pub consultable: bool,
    /// tasks ブロックでタスクを割り振れる
    pub can_delegate: bool,
    /// notify ブロックでデスクトップ通知を出せる
    pub notify: bool,
}
