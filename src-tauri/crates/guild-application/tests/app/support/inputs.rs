//! エージェントの入力の既定値。
use guild_domain::agent::{find_template, AgentInput};

/// テンプレートの既定値から作る入力
pub fn input(template: &str, name: &str) -> AgentInput {
    let defaults = find_template(template).unwrap_or_else(|| panic!("テンプレート {template} がありません")).defaults;
    AgentInput {
        name: name.to_owned(),
        tags: defaults.tags,
        avatar: "🙂".to_owned(),
        color: "#cb9d2a".to_owned(),
        frame: String::new(),
        role: format!("{name}の役割"),
        voice: Default::default(),
        personality: String::new(),
        tone: String::new(),
        expertise: format!("{name}の専門"),
        backend: "claude".to_owned(),
        model: String::new(),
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
