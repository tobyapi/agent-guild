//! チャンネルごとの役割（版14）: ふるまいは行の役割の既定で決まり、行のスイッチの保存値は読まない。行がなければ先頭タグの役割の既定。

use guild_domain::agent::{assigned_channel_role, find_role_card, templates, Agent, UnmentionedPolicy};
use guild_domain::author::Author;
use guild_domain::channel::{Channel, ChannelRole};
use guild_domain::conversation::{route_human_message, ResponderHistory, RoutingContext};
use guild_domain::ids::AgentId;

use super::support::{agent_at, channel, ids, message};

/// スイッチの保存値が役割の既定と食い違う行（版14 の移行で写した行など）
fn stale_row(agent: &Agent, role: Option<&str>, on: bool) -> ChannelRole {
    ChannelRole {
        agent_id: agent.id.clone(),
        role: role.map(str::to_owned),
        unmentioned: if on { UnmentionedPolicy::Lead } else { UnmentionedPolicy::Ignore },
        consultable: on,
        can_delegate: on,
        notify: on,
    }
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
fn without_a_row_the_agent_behaves_like_a_newly_created_agent() {
    let manager = agent_at("boss", "manager", "ボス", 0);
    let lobby = channel("c1", &["me", "boss"]);
    assert_eq!(manager.behavior_in(&lobby), manager.behavior());
    assert!(manager.behavior().notify && manager.behavior().can_delegate);
    assert!(!agent_at("w", "worker", "ワーカー", 1).behavior().notify);

    // 保存したスイッチではなく、新しく作った人の行（先頭タグの役割の既定）で動く
    let mut worker = agent_at("w", "worker", "ワーカー", 1);
    worker.unmentioned = UnmentionedPolicy::Lead;
    worker.can_delegate = true;
    let fresh = worker.new_channel_role();
    let behavior = worker.behavior_in(&lobby);
    assert_eq!(
        (behavior.unmentioned, behavior.consultable, behavior.can_delegate, behavior.notify),
        (fresh.unmentioned, fresh.consultable, fresh.can_delegate, fresh.notify)
    );
    assert!(behavior.unmentioned != UnmentionedPolicy::Lead && !behavior.can_delegate);
    assert_eq!(behavior.permissions, worker.behavior().permissions, "権限と自発活動は本人の値のまま");

    // 役割表にない肩書きは全部オフ（名前を呼ばれたときだけ返事する）
    let mut free = agent_at("f", "worker", "フリー", 2);
    free.tags = vec!["独自タグ".to_owned()];
    free.unmentioned = UnmentionedPolicy::Answer;
    let behavior = free.behavior_in(&lobby);
    assert_eq!(behavior.unmentioned, UnmentionedPolicy::Ignore);
    assert!(!behavior.consultable && !behavior.can_delegate && !behavior.notify);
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
fn the_role_name_of_the_row_decides_the_switches_and_the_stored_values_are_ignored() {
    let worker = agent_at("w", "worker", "ワーカー", 1);
    // role-ideator は旧版の行に残る、いまは無い役割（役割なしと同じ）
    let roles: Vec<_> = templates()
        .iter()
        .map(|t| Some(format!("role-{}", t.id)))
        .chain([Some("role-ideator".to_owned()), None])
        .collect();
    for role in &roles {
        let expected = assigned_channel_role(worker.id.clone(), role.as_deref().and_then(find_role_card));
        for on in [true, false] {
            let mut room = channel("c1", &["me", "w"]);
            room.roles = vec![stale_row(&worker, role.as_deref(), on)];
            let behavior = worker.behavior_in(&room);
            assert_eq!(
                (behavior.unmentioned, behavior.consultable, behavior.can_delegate, behavior.notify),
                (expected.unmentioned, expected.consultable, expected.can_delegate, expected.notify),
                "{role:?} / 保存値 {on}"
            );
            assert_eq!(behavior.permissions, worker.behavior().permissions);
            assert_eq!(behavior.autonomy_enabled, worker.behavior().autonomy_enabled);
        }
    }
    let other = channel("c2", &["me", "w"]);
    assert_eq!(worker.behavior_in(&other), worker.behavior(), "ほかのチャンネルの行は見ない");
}

#[test]
fn an_agent_left_on_its_old_switches_answers_only_when_named() {
    let agents = vec![agent_at("w", "worker", "ワーカー", 1)];
    let mut room = channel("c1", &["me", "w"]);
    room.roles = vec![stale_row(&agents[0], None, true)];
    assert!(responders(&room, &agents).is_empty(), "役割なしなら、前のスイッチがオンでも名前なしには返事しない");
    let ready = vec!["claude".to_owned()];
    let ctx = RoutingContext {
        channel: &room,
        agents: &agents,
        ready_backends: &ready,
        history: ResponderHistory::default(),
    };
    let mut named = message(1, Author::Human, "@ワーカー こんにちは");
    named.mentions = ids(&["w"]);
    let jobs = route_human_message(&named, &ctx).jobs;
    assert_eq!(jobs.into_iter().map(|job| job.agent_id).collect::<Vec<_>>(), ids(&["w"]));
}

#[test]
fn unmentioned_routing_reads_the_role_of_the_channel() {
    let agents = vec![agent_at("boss", "manager", "ボス", 0), agent_at("w", "worker", "ワーカー", 1)];
    let mut room = channel("c1", &["me", "boss", "w"]);
    let mut assign = |boss: Option<&str>, worker: Option<&str>| {
        let cards = [boss, worker].map(|role| role.and_then(find_role_card));
        room.roles = agents.iter().zip(cards).map(|(a, card)| assigned_channel_role(a.id.clone(), card)).collect();
        responders(&room, &agents)
    };
    assert_eq!(assign(Some("manager"), Some("worker")), ids(&["boss"]), "作ったときの役割のまま");
    assert_eq!(assign(None, Some("worker")), ids(&["w"]), "このチャンネルでは boss が答えない");
    assert_eq!(assign(Some("manager"), Some("manager")).len(), 1, "同じ段に 2 人いても答えるのは 1 人");
}
