//! 振り分け §7-1: メンションなしの人間の発言に答える 1 人の選び方（全員がどのチャンネルのメンバーでもある前提）。

use guild_domain::agent::{Agent, UnmentionedPolicy};
use guild_domain::author::Author;
use guild_domain::channel::Channel;
use guild_domain::conversation::{route_human_message, DirectReplies, ResponderHistory, Routing, RoutingContext};
use guild_domain::ids::AgentId;
use guild_domain::message::MessageKind;

use super::support::{agent_at, channel, ids, message, with_saved_roles};

fn targets(routing: &Routing) -> Vec<AgentId> {
    routing.jobs.iter().map(|job| job.agent_id.clone()).collect()
}

/// 全員がメンバーのチャンネル（今の作り）と、マネージャー 3 人を足した顔ぶれ
fn everyone() -> (Vec<Agent>, Channel) {
    let mut codex_worker = agent_at("sora", "worker", "ソラ", 1);
    codex_worker.backend = "codex".to_owned();
    let mut agents = vec![
        agent_at("haru2", "worker", "ハル2", 3),
        codex_worker,
        agent_at("haru", "worker", "ハル", 2),
        agent_at("logica", "expert", "ロジカ", 0),
        agent_at("kai", "worker", "カイ", 4),
    ];
    agents.push(agent_at("kaname", "manager", "カナメ", 9));
    agents.push(agent_at("mio", "manager", "ミオ", 8));
    agents.push(agent_at("rin", "manager", "リン", 10));
    let mut members = vec!["me"];
    members.extend(agents.iter().map(|agent| agent.id.as_str()));
    let lobby = channel("c1", &members);
    (agents, lobby)
}

fn replies(answered: &[&str], failed: &[&str]) -> DirectReplies {
    DirectReplies { answered: ids(answered), failed: ids(failed) }
}

fn pick_with(
    agents: &[Agent],
    lobby: &Channel,
    ready: &[&str],
    here: &DirectReplies,
    anywhere: &DirectReplies,
) -> Routing {
    let ready: Vec<String> = ready.iter().map(|b| (*b).to_owned()).collect();
    let history = ResponderHistory { here, anywhere };
    let ctx = RoutingContext { channel: lobby, agents, ready_backends: &ready, history };
    route_human_message(&message(1, Author::Human, "こんにちは"), &ctx)
}

#[test]
fn only_one_lead_answers_even_when_everyone_is_a_member() {
    let (agents, lobby) = everyone();
    let none = DirectReplies::NONE;
    let routing = pick_with(&agents, &lobby, &["claude", "codex"], &none, &none);
    assert_eq!(targets(&routing), ids(&["mio"]), "lead 3 人でもジョブは 1 件（記録がなければ作成が一番古い人）");
}

#[test]
fn the_lead_who_last_answered_the_human_here_is_chosen() {
    let (agents, lobby) = everyone();
    let here = replies(&["haru", "rin", "kaname"], &[]);
    let anywhere = replies(&["kaname"], &[]);
    let routing = pick_with(&agents, &lobby, &["claude"], &here, &anywhere);
    assert_eq!(targets(&routing), ids(&["rin"]), "このチャンネルの記録が先。段の外（haru）は飛ばす");
}

#[test]
fn a_chosen_lead_whose_backend_is_not_ready_is_passed_over() {
    let (mut agents, lobby) = everyone();
    agents.iter_mut().filter(|a| a.id.as_str() == "rin").for_each(|a| a.backend = "codex".to_owned());
    let here = replies(&["rin", "kaname"], &[]);
    let routing = pick_with(&agents, &lobby, &["claude"], &here, &DirectReplies::NONE);
    assert_eq!(targets(&routing), ids(&["kaname"]));
}

#[test]
fn a_lead_whose_latest_direct_reply_failed_is_skipped() {
    let (agents, lobby) = everyone();
    let here = replies(&["kaname"], &["rin"]);
    let routing = pick_with(&agents, &lobby, &["claude"], &here, &DirectReplies::NONE);
    assert_eq!(targets(&routing), ids(&["kaname"]));

    let here = replies(&[], &["mio"]);
    let anywhere = replies(&["mio"], &[]);
    let routing = pick_with(&agents, &lobby, &["claude"], &here, &anywhere);
    assert_eq!(targets(&routing), ids(&["kaname"]), "ここで失敗した人は全チャンネルの記録でも、作成順でも後回し");
}

#[test]
fn falls_back_to_the_record_across_all_channels() {
    let (agents, lobby) = everyone();
    let anywhere = replies(&["rin"], &[]);
    let routing = pick_with(&agents, &lobby, &["claude"], &DirectReplies::NONE, &anywhere);
    assert_eq!(targets(&routing), ids(&["rin"]));
}

#[test]
fn answer_and_fallback_tiers_also_send_one_job() {
    let (agents, lobby) = everyone();
    let without_leads: Vec<Agent> =
        agents.into_iter().filter(|a| !["kaname", "mio", "rin"].contains(&a.id.as_str())).collect();
    let here = replies(&["haru2"], &[]);
    let routing = pick_with(&without_leads, &lobby, &["claude", "codex"], &here, &DirectReplies::NONE);
    assert_eq!(targets(&routing), ids(&["haru2"]), "answer の段も 1 件");

    let experts_only: Vec<Agent> = without_leads
        .into_iter()
        .map(|mut a| {
            if a.id.as_str() != "logica" {
                a.unmentioned = UnmentionedPolicy::Ignore;
            }
            a
        })
        .chain([agent_at("sage", "expert", "セージ", 7)])
        .collect();
    let mut members = vec!["me"];
    members.extend(experts_only.iter().map(|agent| agent.id.as_str()));
    let lobby = with_saved_roles(channel("c1", &members), &experts_only);
    let routing = pick_with(&experts_only, &lobby, &["claude"], &DirectReplies::NONE, &DirectReplies::NONE);
    assert_eq!(targets(&routing), ids(&["logica"]), "fallback の段も 1 件");
}

#[test]
fn direct_replies_count_only_each_agents_latest_chat_or_error() {
    let rows = [
        (AgentId::new("rin"), MessageKind::Error),
        (AgentId::new("kaname"), MessageKind::Chat),
        (AgentId::new("rin"), MessageKind::Chat),
        (AgentId::new("mio"), MessageKind::Autonomous),
        (AgentId::new("mio"), MessageKind::Chat),
    ];
    assert_eq!(DirectReplies::from_latest(rows), replies(&["kaname", "mio"], &["rin"]));
}
