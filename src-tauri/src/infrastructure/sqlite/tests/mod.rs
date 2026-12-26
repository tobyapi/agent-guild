//! SQLite アダプタのテスト（メモリ上の DB と一時ファイル）。

mod agent_columns;
mod api_backends;
mod channel_icon;
mod channel_roles;
mod channel_roles_upgrade;
mod channels_messages;
mod choice_answers;
mod delegations;
mod frame_kinds;
mod frames;
mod memory_ledger;
mod memory_store;
mod opening;
mod permissions;
mod preset_refresh;
mod reactions;
mod records;
mod skill_declarations;
mod statistics;

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use guild_application::ports::AgentRepository;
use guild_domain::agent::{find_template, Agent, AgentInput};
use guild_domain::ids::AgentId;

use super::{Database, SqliteAgentRepository};

pub(super) fn memory() -> Arc<Database> {
    Arc::new(Database::open_in_memory().unwrap_or_else(|e| panic!("{e}")))
}

/// 一意な一時フォルダ（テストの最後に消す）
pub(super) fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("guild-test-{name}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap_or_else(|e| panic!("{e}"));
    dir
}

pub(super) fn input(template: &str, name: &str) -> AgentInput {
    let defaults = find_template(template).unwrap().defaults;
    AgentInput {
        name: name.to_owned(),
        tags: defaults.tags,
        avatar: "🌱".to_owned(),
        color: "#cb9d2a".to_owned(),
        frame: String::new(),
        role: "リサーチ".to_owned(),
        voice: Default::default(),
        personality: "好奇心旺盛".to_owned(),
        tone: "丁寧語".to_owned(),
        expertise: String::new(),
        backend: "claude".to_owned(),
        model: "sonnet".to_owned(),
        backend_options: serde_json::Map::new(),
        permissions: None,
        explicit_permissions: None,
        unmentioned: defaults.unmentioned,
        consultable: defaults.consultable,
        can_delegate: defaults.can_delegate,
        autonomy_enabled: defaults.autonomy_enabled,
        autonomy_interval_min: 60,
        autonomy_channel_id: None,
        autonomy_mode: Default::default(),
        persona: Default::default(),
    }
}

/// エージェントを保存して返す
pub(super) fn saved_agent(db: &Arc<Database>, id: &str, name: &str, created_at: i64) -> Agent {
    let agent = Agent::new(AgentId::new(id), input("worker", name), created_at);
    let repository = SqliteAgentRepository::new(db.clone());
    repository.insert(&agent).unwrap_or_else(|e| panic!("{e}"));
    agent
}

mod channel_workspace;

mod voice;
