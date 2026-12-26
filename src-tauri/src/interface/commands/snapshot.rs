//! 全体像とバックエンドの再確認・アプリからのログイン。

use guild_domain::backend::CliUpdateReport;
use guild_domain::ids::{ChannelId, MessageId};
use guild_domain::snapshot::Snapshot;
use tauri::State;

use super::{reject, CommandResult};
use crate::interface::state::AppState;

#[tauri::command]
pub async fn backend_api_key(
    state: State<'_, AppState>,
    backend_id: String,
    action: String,
    key: Option<String>,
) -> CommandResult<String> {
    state.services()?.backends.api_key(&backend_id, &action, key.as_deref()).await.map_err(reject)
}

#[tauri::command]
pub async fn get_backend_auth_modes(
    state: State<'_, AppState>,
) -> CommandResult<std::collections::BTreeMap<String, String>> {
    state.services()?.backends.auth_modes().map_err(reject)
}

#[tauri::command]
pub async fn set_backend_auth_mode(state: State<'_, AppState>, backend_id: String, mode: String) -> CommandResult<()> {
    state.services()?.backends.set_auth_mode(&backend_id, &mode).await.map_err(reject)
}

#[tauri::command]
pub async fn get_snapshot(state: State<'_, AppState>) -> CommandResult<Snapshot> {
    state.services()?.snapshot.get().map_err(reject)
}

/// ランナーの確認結果を待つ。失敗・応答待ち超過は呼び出し元へ返す。
#[tauri::command]
pub async fn refresh_backends(state: State<'_, AppState>) -> CommandResult<()> {
    state.services()?.backends.refresh().await.map_err(reject)
}

/// 利用枠を読み直してもらい、終わるまで待つ。値は state-changed のあと Snapshot.quotas に届く
#[tauri::command]
pub async fn refresh_quotas(state: State<'_, AppState>) -> CommandResult<()> {
    state.services()?.backends.refresh_quotas().await.map_err(reject)
}

#[tauri::command]
pub async fn install_backend_cli(state: State<'_, AppState>, backend_id: String) -> CommandResult<()> {
    state.services()?.backends.install_cli(&backend_id).await.map_err(reject)
}

/// AI の発言に付いた更新ボタンを人間が押した。更新が終わるまで待ち、結果を返す（結果はチャットにも残る）
#[tauri::command]
pub async fn update_backend_cli(
    state: State<'_, AppState>,
    channel_id: ChannelId,
    message_id: MessageId,
    backend_id: String,
) -> CommandResult<CliUpdateReport> {
    let services = state.services()?;
    services.conversation.update_backend_cli(&channel_id, &message_id, &backend_id).await.map_err(reject)
}

/// 止まっているバックエンドのアプリを開き、使えるようになるまで待つ（起動を申告しているバックエンドだけ）
#[tauri::command]
pub async fn start_backend(state: State<'_, AppState>, backend_id: String) -> CommandResult<()> {
    state.services()?.backends.start(&backend_id).await.map_err(reject)
}

/// バックエンドのログインを始め、利用者が終える（窓が閉じる）まで待つ。終わった後の状態は state-changed で届く
#[tauri::command]
pub async fn login_backend(state: State<'_, AppState>, backend_id: String) -> CommandResult<()> {
    state.services()?.backends.login(&backend_id).await.map_err(reject)
}
