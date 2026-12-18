//! 人格の確認（容量ゲージ・実声テスト）、全体設定「表現の豊かさ」、表情の差分のコマンド。

use guild_domain::agent::{AgentExpressions, AgentInput, ExpressionSlot};
use guild_domain::ids::AgentId;
use guild_domain::prompt::{AuditionScene, PromptGauge};
use guild_domain::voice::Expressiveness;
use tauri::State;

use super::{reject, CommandResult};
use crate::interface::state::AppState;

/// 編集中の設定でのシステムプロンプトの占有量（保存しない。agent_id は編集中のエージェント）
#[tauri::command]
pub async fn measure_agent_prompt(
    state: State<'_, AppState>,
    input: AgentInput,
    agent_id: Option<AgentId>,
) -> CommandResult<PromptGauge> {
    state.services()?.persona.gauge(input, agent_id.as_ref()).map_err(reject)
}

/// 編集中の人格で、場面に合う一言を実際のモデルに言ってもらう（保存しない。最長2分）
#[tauri::command]
pub async fn test_agent_voice(
    state: State<'_, AppState>,
    input: AgentInput,
    scene: AuditionScene,
) -> CommandResult<String> {
    state.services()?.persona.voice_test(input, scene).await.map_err(reject)
}

#[tauri::command]
pub async fn get_expressiveness(state: State<'_, AppState>) -> CommandResult<Expressiveness> {
    state.services()?.global_instructions.expressiveness().map_err(reject)
}

/// 次のエージェントの実行から反映する
#[tauri::command]
pub async fn set_expressiveness(state: State<'_, AppState>, level: Expressiveness) -> CommandResult<()> {
    state.services()?.global_instructions.set_expressiveness(level).map_err(reject)
}

/// 表情の差分（スロット → data URL。画像のないスロットは入らない）
#[tauri::command]
pub async fn get_agent_expressions(state: State<'_, AppState>, agent_id: AgentId) -> CommandResult<AgentExpressions> {
    state.services()?.expressions.get(&agent_id).map_err(reject)
}

/// 表情を1つ差し替える（image が null なら消す）。expressions-changed でも届く
#[tauri::command]
pub async fn set_agent_expression(
    state: State<'_, AppState>,
    agent_id: AgentId,
    slot: ExpressionSlot,
    image: Option<String>,
) -> CommandResult<AgentExpressions> {
    state.services()?.expressions.set(&agent_id, slot, image.as_deref()).map_err(reject)
}

/// 画像を描けるバックエンドに表情シートを描いてもらい、切り出して入れ替える（最長10分）
#[tauri::command]
pub async fn generate_agent_expressions(
    state: State<'_, AppState>,
    agent_id: AgentId,
    backend_id: String,
) -> CommandResult<AgentExpressions> {
    state.services()?.expressions.generate(&agent_id, &backend_id).await.map_err(reject)
}

#[tauri::command]
pub async fn cancel_expression_generation(state: State<'_, AppState>) -> CommandResult<()> {
    state.services()?.expressions.cancel_generation().await;
    Ok(())
}
