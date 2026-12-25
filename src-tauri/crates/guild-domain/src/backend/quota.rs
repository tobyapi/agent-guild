//! 利用枠（残量）と使用量の読み取り値。TS の QuotaReading（Snapshot.quotas）。
//! 残りは「残っている割合」を 0〜100 の整数で持つ（使用率ではない）。単位の変換はランナーが済ませて送る。
//! バックエンドごとに最新の1件。同じ account のエージェントは同じ枠を見る（人数分に数えない）。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuotaPeriod {
    FiveHour,
    Daily,
    Weekly,
    Monthly,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuotaState {
    Ok,
    Unknown,
    Local,
    NeedsAuth,
    Unsupported,
    Error,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuotaScope {
    SinceStart,
    Today,
    Lifetime,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaWindow {
    pub period: QuotaPeriod,
    pub label: String,
    /// 残りの割合（0〜100 の整数）。None は不明
    pub remaining_percent: Option<u8>,
    /// 回復する時刻（Unix ミリ秒）
    pub resets_at: Option<i64>,
    pub limited: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaTokens {
    pub scope: QuotaScope,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaReading {
    pub backend: String,
    /// 同じログインを表すキー（同じなら同じ枠）
    pub account: String,
    pub state: QuotaState,
    pub detail: String,
    pub plan: Option<String>,
    pub windows: Vec<QuotaWindow>,
    pub tokens: Option<QuotaTokens>,
    /// 読み取った時刻（Unix ミリ秒）
    pub observed_at: i64,
}
