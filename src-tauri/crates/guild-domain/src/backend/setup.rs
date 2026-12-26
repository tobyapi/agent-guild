//! バックエンドごとの違いのうち、アダプタが申告するもの: アプリからのセットアップ
//! （インストール・起動・ログイン・API キー）。Rust と React はバックエンドの ID で分岐せず、この申告だけを見る。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// アプリからのセットアップのうち、このバックエンドでできること（TS の BackendSetup）
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendSetup {
    /// 認証方式を選べる場合の現在値
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auth_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manual_cli: Option<ManualCli>,
    /// 使えない（unavailable）ときに出す、CLI のインストールの案内
    pub install: Option<InstallGuide>,
    /// 止まっている（stopped）ときに、アプリから起動できる
    pub start: Option<StartSpec>,
    /// アプリからログインを始められる（login_backend）
    pub login: Option<LoginSpec>,
    /// アプリに API キーを保存できる（backend_api_key）
    pub api_key: Option<ApiKeySpec>,
    /// 利用者の環境に入っている CLI を、アプリから更新できる（update_backend_cli）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update: Option<UpdateSpec>,
}

/// 自動インストールに対応しない CLI 向けの手動操作ガイド
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualCli {
    pub binary: String,
    pub docs_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub login_command: Option<String>,
}

/// CLI の公式インストーラー（macOS・Linux 用のシェルスクリプト。TS の InstallGuide）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallGuide {
    /// 入れる CLI の名前（例: 「Claude Code」）
    pub cli: String,
    pub publisher: String,
    /// インストーラーの URL（https）
    pub script_url: String,
    /// インストーラーを実行するシェル（絶対パス）
    pub shell: String,
    /// 入る実行ファイルの名前（~/.local/bin の中）
    pub binary: String,
    /// インストーラーに渡す環境変数。値の `{bin}` はインストール先に置き換える
    pub env: BTreeMap<String, String>,
    pub docs_url: String,
    pub login_command: String,
    /// 画面での案内専用。自動実行しない
    #[serde(skip_serializing_if = "Option::is_none")]
    pub windows_command: Option<String>,
}

/// TS の StartSpec
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartSpec {
    /// 起動する macOS のアプリ（bundle ID）
    pub mac_bundle_id: String,
}

/// TS の LoginSpec
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginSpec {
    /// ログインのボタンの文言
    pub label: String,
    /// ログインを待っている間の案内
    pub waiting: String,
}

/// TS の ApiKeySpec
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeySpec {
    /// 保存したキーがないときに使う環境変数の名前
    pub env_var: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issuer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// 利用者の環境に入っている CLI の、アプリからの更新（TS の UpdateSpec）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSpec {
    /// 更新する CLI の名前（ボタンとお知らせに使う）
    pub cli: String,
    /// AI が a2ui ブロックに書ける合図の名前。実行するものはランナーのアダプタが決める
    pub signal: String,
}
