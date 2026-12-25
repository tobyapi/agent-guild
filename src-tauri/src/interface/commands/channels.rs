//! チャンネルとメンバーのコマンド。

use guild_domain::author::MemberId;
use guild_domain::channel::Channel;
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::statistics::ChannelStatistics;
use tauri::State;

use super::{reject, CommandResult};
use crate::interface::state::AppState;

#[tauri::command]
pub async fn get_channel_statistics(
    state: State<'_, AppState>,
    channel_id: ChannelId,
) -> CommandResult<ChannelStatistics> {
    state.services()?.channels.statistics(&channel_id).map_err(reject)
}

/// 人間は常にメンバーに入る。icon は絵文字1つ（空なら # を出す）
#[tauri::command]
pub async fn create_channel(
    state: State<'_, AppState>,
    name: String,
    topic: String,
    icon: String,
    member_ids: Vec<MemberId>,
) -> CommandResult<Channel> {
    state.services()?.channels.create(&name, &topic, &icon, &member_ids).map_err(reject)
}

#[tauri::command]
pub async fn update_channel(
    state: State<'_, AppState>,
    id: ChannelId,
    name: String,
    topic: String,
    icon: String,
) -> CommandResult<Channel> {
    state.services()?.channels.update(&id, &name, &topic, &icon).map_err(reject)
}

#[tauri::command]
pub async fn delete_channel(state: State<'_, AppState>, id: ChannelId) -> CommandResult<()> {
    state.services()?.channels.delete(&id).await.map_err(reject)
}

#[tauri::command]
pub async fn add_channel_member(
    state: State<'_, AppState>,
    channel_id: ChannelId,
    member_id: MemberId,
) -> CommandResult<()> {
    state.services()?.channels.add_member(&channel_id, &member_id).map_err(reject)
}

#[tauri::command]
pub async fn remove_channel_member(
    state: State<'_, AppState>,
    channel_id: ChannelId,
    member_id: MemberId,
) -> CommandResult<()> {
    state.services()?.channels.remove_member(&channel_id, &member_id).await.map_err(reject)
}

/// 今のチャンネルでのエージェントの役割を変える（role は役割カードの名前 "role-manager" など。null は役割なし）
#[tauri::command]
pub async fn set_channel_role(
    state: State<'_, AppState>,
    channel_id: ChannelId,
    agent_id: AgentId,
    role: Option<String>,
) -> CommandResult<Channel> {
    state.services()?.channels.set_role(&channel_id, &agent_id, role.as_deref()).map_err(reject)
}
