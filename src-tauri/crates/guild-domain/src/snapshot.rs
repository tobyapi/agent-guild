//! 画面の初期表示と state-changed のたびに React が取り直す全体像。

use serde::{Deserialize, Serialize};

use super::activity::ActivityState;
use super::agent::{Agent, AgentTemplate};
use super::backend::{BackendInfo, QuotaReading, RuntimeStatus};
use super::channel::Channel;
use super::frame::CustomFrame;
use super::guild::GuildProfile;
use super::profile::Profile;

/// TS の Snapshot
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// ギルドの名前と紋
    pub guild: GuildProfile,
    pub me: Profile,
    /// 削除済み（deletedAt あり）も含む
    pub agents: Vec<Agent>,
    pub channels: Vec<Channel>,
    /// ランナーが ready でなければ空
    pub backends: Vec<BackendInfo>,
    /// エージェント作成のテンプレート
    pub templates: Vec<AgentTemplate>,
    /// いまは無い役割の担当の書き出し（全言語）。保存した担当を、利用者が書いた文と見分ける
    pub retired_role_texts: Vec<String>,
    /// 生成したアイコンの枠（作成順。内蔵の枠は React が持つ）
    pub frames: Vec<CustomFrame>,
    pub runtime: RuntimeStatus,
    pub activity: ActivityState,
    /// バックエンドごとの最新の利用枠（まだ読んでいなければ空）
    pub quotas: Vec<QuotaReading>,
}
