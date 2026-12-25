//! チャンネルごとの役割（版14）: 役割のスイッチはチャンネルの行から読み、行がなければ本人の既定。

use guild_domain::agent::{Agent, UnmentionedPolicy};
use guild_domain::author::Author;
use guild_domain::channel::{Channel, ChannelRole};
use guild_domain::conversation::{route_human_message, ResponderHistory, RoutingContext};
use guild_domain::ids::AgentId;

use super::support::{agent_at, channel, ids, message};

fn role(agent: &Agent, unmentioned: UnmentionedPolicy, can_delegate: bool, notify: bool) -> ChannelRole {
    ChannelRole { unmentioned, can_delegate, notify, ..agent.default_channel_role() }
}

fn responders(channel: &Channel, agents: &[Agent]) -> Vec<AgentId> {
    let ready = vec!["claude".to_owned()];
    let ctx = RoutingContext { channel, agents, ready_backends: &ready, history: ResponderHistory::default() };
    route_human_message(&message(1, Author::Human, "こんにちは"), &ctx)
        .jobs
        .into_iter()
        .map(|job| job.agent_id)
        .collect()
}

#[test]
fn without_a_row_the_agent_behaves_as_its_own_defaults() {
    let manager = agent_at("boss", "manager", "ボス", 0);
    let lobby = channel("c1", &["me", "boss"]);
    assert_eq!(manager.behavior_in(&lobby), manager.behavior());
    assert!(manager.behavior().notify && manager.behavior().can_delegate);
    assert!(!agent_at("w", "worker", "ワーカー", 1).behavior().notify);
}

#[test]
fn the_default_row_copies_the_saved_values_not_the_template() {
    let mut worker = agent_at("w", "worker", "ワーカー", 1);
    worker.unmentioned = UnmentionedPolicy::Ignore;
    worker.can_delegate = true;
    let row = worker.default_channel_role();
    assert_eq!(row.role.as_deref(), Some("role-worker"));
    assert_eq!((row.unmentioned, row.can_delegate, row.notify), (UnmentionedPolicy::Ignore, true, false));
    let mut free = agent_at("f", "worker", "フリー", 2);
    free.tags = vec!["独自タグ".to_owned()];
    assert_eq!(free.default_channel_role().role, None);
}

#[test]
fn the_row_of_the_channel_overrides_the_switches_but_not_permissions_or_autonomy() {
    let worker = agent_at("w", "worker", "ワーカー", 1);
    let mut room = channel("c1", &["me", "w"]);
    room.roles = vec![role(&worker, UnmentionedPolicy::Lead, true, true)];
    let behavior = worker.behavior_in(&room);
    assert_eq!((behavior.unmentioned, behavior.can_delegate, behavior.notify), (UnmentionedPolicy::Lead, true, true));
    assert_eq!(behavior.permissions, worker.behavior().permissions);
    assert_eq!(behavior.autonomy_enabled, worker.behavior().autonomy_enabled);
    let other = channel("c2", &["me", "w"]);
    assert_eq!(worker.behavior_in(&other), worker.behavior(), "ほかのチャンネルの行は見ない");
}

#[test]
fn unmentioned_routing_reads_the_role_of_the_channel() {
    let agents = vec![agent_at("boss", "manager", "ボス", 0), agent_at("w", "worker", "ワーカー", 1)];
    let mut room = channel("c1", &["me", "boss", "w"]);
    room.roles = agents.iter().map(Agent::default_channel_role).collect();
    assert_eq!(responders(&room, &agents), ids(&["boss"]), "写した直後は今と同じ");
    room.roles[0].unmentioned = UnmentionedPolicy::Ignore;
    assert_eq!(responders(&room, &agents), ids(&["w"]), "このチャンネルでは boss が答えない");
    room.roles[1].unmentioned = UnmentionedPolicy::Lead;
    room.roles[0].unmentioned = UnmentionedPolicy::Lead;
    assert_eq!(responders(&room, &agents).len(), 1, "同じ段に 2 人いても答えるのは 1 人");
}
