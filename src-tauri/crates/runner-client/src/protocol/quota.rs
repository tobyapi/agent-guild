//! 利用枠（残量）と使用量の読み取り値（`agent-runner/src/protocol-quota.ts` と同じ JSON）。
//! 残りは「残っている割合」を 0〜100 で持つ（使用率ではない）。単位の変換はランナーが済ませて送る。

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

/// 届いた読み取り値で置き換える（バックエンドごとに最新の1件。認証方式が変わったら古い値は捨てる）
pub(crate) fn merge_quotas(current: &mut Vec<QuotaReading>, readings: Vec<QuotaReading>) -> bool {
    let mut changed = false;
    for reading in readings {
        match current.iter_mut().find(|item| item.backend == reading.backend) {
            Some(item) if *item == reading => {}
            Some(item) => {
                *item = reading;
                changed = true;
            }
            None => {
                current.push(reading);
                changed = true;
            }
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reading(backend: &str, account: &str, observed_at: i64) -> QuotaReading {
        QuotaReading {
            backend: backend.into(),
            account: account.into(),
            state: QuotaState::Unknown,
            detail: String::new(),
            plan: None,
            windows: Vec::new(),
            tokens: None,
            observed_at,
        }
    }

    #[test]
    fn same_backend_is_replaced_and_others_are_kept() {
        let mut current = vec![reading("codex", "codex:desktop", 1), reading("claude", "claude:desktop", 1)];
        assert!(merge_quotas(&mut current, vec![reading("codex", "codex:api", 2)]));
        assert_eq!(current.len(), 2);
        assert_eq!(current[0].account, "codex:api");
        assert!(merge_quotas(&mut current, vec![reading("agy", "agy:desktop", 2)]));
        assert_eq!(current.len(), 3);
    }

    #[test]
    fn identical_reading_is_not_a_change() {
        let mut current = vec![reading("codex", "codex:desktop", 1)];
        assert!(!merge_quotas(&mut current, vec![reading("codex", "codex:desktop", 1)]));
    }
}
