//! The channel webview can open and dismiss the sheet. Its contents never cross Tauri IPC.
use guild_domain::error::{CommandError, ErrorCode};
use guild_domain::ids::{AgentId, ChannelId};
use tauri::WebviewWindow;

use super::CommandResult;

#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "macos")]
mod result;
#[cfg(target_os = "macos")]
mod transport;

#[cfg(target_os = "macos")]
pub(crate) struct PanelRuntime {
    pub spawner: std::sync::Arc<dyn guild_application::ports::Spawner>,
    pub state_changed: &'static str,
}

#[tauri::command]
pub async fn private_search_panel(
    window: WebviewWindow,
    agent_id: AgentId,
    channel_id: ChannelId,
    open: bool,
) -> CommandResult<()> {
    #[cfg(target_os = "macos")]
    if window.label() == "main" {
        return mac::panel(window, agent_id, channel_id, open).await;
    }
    let _ = (window, agent_id, channel_id, open);
    Err(unavailable())
}

fn unavailable() -> CommandError {
    CommandError::new(ErrorCode::Unavailable, "Private Google search requires the macOS desktop window")
}
