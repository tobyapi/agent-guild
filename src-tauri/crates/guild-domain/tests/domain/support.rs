//! テスト用のデータ作成。エージェントはテンプレート（"worker" / "expert" / "manager" など）の既定値から作る。

use guild_domain::agent::{assigned_channel_role, find_role_card, find_template, Agent, AgentInput, Permissions};
use guild_domain::author::{Author, MemberId};
use guild_domain::backend::{BackendInfo, BackendSetup, BackendStatus};
use guild_domain::channel::Channel;
use guild_domain::ids::{AgentId, ChannelId, MessageId};
use guild_domain::message::{Message, MessageKind};

pub fn input(template: &str, name: &str) -> AgentInput {
    let defaults = find_template(template).unwrap_or_else(|| panic!("テンプレート {template} がありません")).defaults;
    AgentInput {
        name: name.to_owned(),
        avatar: "🙂".to_owned(),
        color: "#5865f2".to_owned(),
        frame: String::new(),
        tags: defaults.tags,
        role: format!("{name}の役割"),
        voice: Default::default(),
        personality: "まじめ".to_owned(),
        tone: "丁寧語".to_owned(),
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

/// created_at は作成順（default_responders の並び）を決める
pub fn agent_at(id: &str, template: &str, name: &str, created_at: i64) -> Agent {
    Agent::new(AgentId::new(id), input(template, name), created_at)
}

pub fn agent(id: &str, template: &str, name: &str) -> Agent {
    agent_at(id, template, name, 0)
}

/// members は "me" かエージェント ID
pub fn channel(id: &str, members: &[&str]) -> Channel {
    Channel {
        history_after_seq: 0,
        guard_old_roots: false,
        is_lobby: false,
        id: ChannelId::new(id),
        name: "ロビー".to_owned(),
        topic: "雑談".to_owned(),
        icon: String::new(),
        member_ids: members.iter().map(|m| MemberId::from((*m).to_owned())).collect(),
        roles: Vec::new(),
        created_at: 0,
    }
}

/// 各エージェントの役割の行を入れたチャンネル（role_of は役割表の ID。None は役割なし）。
/// 行がなければ先頭タグの役割で動くので、ほかの役割での動きを確かめる試験はこれを通す
pub fn with_roles(mut channel: Channel, agents: &[Agent], role_of: impl Fn(&str) -> Option<&'static str>) -> Channel {
    channel.roles = agents
        .iter()
        .filter(|agent| agent.is_active())
        .map(|agent| assigned_channel_role(agent.id.clone(), role_of(agent.id.as_str()).and_then(find_role_card)))
        .collect();
    channel
}

/// id は "m{seq}"、起点は自分、depth 0、メンションなし（必要ならテストで書き換える）
pub fn message(seq: i64, author: Author, content: &str) -> Message {
    let id = MessageId::new(format!("m{seq}"));
    Message {
        id: id.clone(),
        seq,
        channel_id: ChannelId::new("c1"),
        author_id: author,
        content: content.to_owned(),
        skill_usage: None,
        attachments: Vec::new(),
        kind: MessageKind::Chat,
        mentions: Vec::new(),
        reply_to_id: None,
        root_id: id,
        depth: 0,
        delegation_id: None,
        created_at: 0,
        reactions: Vec::new(),
    }
}

pub fn by(agent_id: &str) -> Author {
    Author::Agent(AgentId::new(agent_id))
}

pub fn ids(values: &[&str]) -> Vec<AgentId> {
    values.iter().map(|v| AgentId::new(*v)).collect()
}

/// すべての権限
pub const ALL: Permissions = Permissions {
    web_search: true,
    web_fetch: true,
    read_files: true,
    read_anywhere: true,
    write_files: true,
    write_anywhere: true,
    run_commands: true,
    skills: true,
};

/// 作業者の役割の初期値（1.0.26 から外の読み取りも含めて、すべての権限）
pub const WORKER: Permissions = ALL;

pub fn backend(id: &str) -> BackendInfo {
    BackendInfo {
        id: id.to_owned(),
        label: id.to_owned(),
        models: Vec::new(),
        default_model: String::new(),
        capabilities: ALL,
        status: BackendStatus::Ready,
        status_message: String::new(),
        options: Vec::new(),
        permission_rules: Vec::new(),
        strict_permission_rules: Vec::new(),
        leak_risks: Vec::new(),
        unrestricted: Vec::new(),
        required_permissions: Vec::new(),
        legacy_read_with_outside_write: false,
        mid_run_post: None,

        tools_option: None,
        local: false,
        frame_generation: false,
        background_generation: false,
        theme_generation: false,
        setup: BackendSetup::default(),
    }
}
