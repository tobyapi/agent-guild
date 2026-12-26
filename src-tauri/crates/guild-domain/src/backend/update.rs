//! 利用者の環境に入っている CLI の更新の結果。

use serde::{Deserialize, Serialize};

/// ランナーが返す結果（agent-runner の CliUpdateResult と同じ JSON）。失敗は `RuntimeError` で届く
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum CliUpdate {
    /// その CLI を使う実行があるか、更新中なので、始めなかった
    Busy,
    Updated {
        before: String,
        after: String,
    },
    /// すでに最新だった
    Latest {
        version: String,
    },
}

/// 更新ボタンを押した結果の種類
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CliUpdateStatus {
    Updated,
    Latest,
    Failed,
    /// 始めなかった（チャットには残さない）
    Busy,
}

/// 画面に返す結果（TS の CliUpdateReport）。message はいまの言語の文面
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliUpdateReport {
    pub status: CliUpdateStatus,
    pub message: String,
}
