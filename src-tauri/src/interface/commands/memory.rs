//! 記憶の手帳のコマンド（エージェントの記憶とチャンネルの黒板を見る・足す・直す・消す・話題ごと忘れる）。

use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::memory::{CardPatch, MemoryCard, MemoryLedger, NewCard};
use tauri::State;

use super::{reject, CommandResult};
use crate::interface::state::AppState;

/// エージェント1人の記憶（刻印・エピソード・氷室）と、プロンプトに入る量の目安
#[tauri::command]
pub async fn get_memory_ledger(state: State<'_, AppState>, agent_id: String) -> CommandResult<MemoryLedger> {
    state.services()?.memory.ledger(&AgentId::new(agent_id)).map_err(reject)
}

/// チャンネルの黒板
#[tauri::command]
pub async fn list_board(state: State<'_, AppState>, channel_id: String) -> CommandResult<Vec<MemoryCard>> {
    state.services()?.memory.board(&ChannelId::new(channel_id)).map_err(reject)
}

#[tauri::command]
pub async fn add_memory(state: State<'_, AppState>, input: NewCard) -> CommandResult<MemoryCard> {
    state.services()?.memory.add(input).map_err(reject)
}

/// 指定した項目だけを変える（刻印への昇格・範囲の変更・氷室送りもここ）
#[tauri::command]
pub async fn update_memory(state: State<'_, AppState>, id: i64, patch: CardPatch) -> CommandResult<MemoryCard> {
    state.services()?.memory.update(id, patch).map_err(reject)
}

#[tauri::command]
pub async fn delete_memory(state: State<'_, AppState>, id: i64) -> CommandResult<()> {
    state.services()?.memory.delete(id).map_err(reject)
}

/// topic を含む記憶をまとめて忘れ、消した件数を返す
#[tauri::command]
pub async fn forget_memory_topic(state: State<'_, AppState>, agent_id: String, topic: String) -> CommandResult<usize> {
    state.services()?.memory.forget_topic(&AgentId::new(agent_id), &topic).map_err(reject)
}
