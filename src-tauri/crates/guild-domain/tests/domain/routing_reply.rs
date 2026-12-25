//! 振り分け §7-2・§7-3: エージェントの返答と、返答がなかったとき。

use guild_domain::agent::Agent;
use guild_domain::conversation::{
    route_no_answer, route_reply, JobMode, JobSpec, NoAnswer, Notice, ResponderHistory, Routing, RoutingContext,
};
use guild_domain::ids::{AgentId, MessageId};
use guild_domain::locale::Language;
use guild_domain::message::Message;

use super::support::{agent, by, channel, ids, message, with_saved_roles};

fn agents() -> Vec<Agent> {
    let mut ghost = agent("ghost", "worker", "ゴースト");
    ghost.deleted_at = Some(1);
    vec![
        agent("haru", "worker", "ハル"),
        agent("sora", "worker", "ソラ"),
        agent("logica", "expert", "ロジカ"),
        agent("gear", "expert", "ギア"),
        agent("kai", "worker", "カイ"),
        ghost,
    ]
}

/// author の返答（depth・メンション・起点 m1）と、それを生んだジョブ（returnTo）
fn reply(author: &str, depth: u32, mentions: &[&str], return_to: &[&str]) -> (Message, JobSpec) {
    let mut message = message(10, by(author), "返答");
    message.depth = depth;
    message.mentions = ids(mentions);
    message.root_id = MessageId::new("m1");
    let mut job = JobSpec::respond(AgentId::new(author), &message, JobMode::Reply, ids(return_to));
    job.depth = depth;
    (message, job)
}

fn route(message: &Message, job: &JobSpec) -> Routing {
    let lobby = channel("c1", &["me", "haru", "sora", "logica", "ghost"]);
    let agents = agents();
    let ctx =
        RoutingContext { channel: &lobby, agents: &agents, ready_backends: &[], history: ResponderHistory::default() };
    route_reply(message, job, &ctx)
}

fn summary(routing: &Routing) -> Vec<(String, JobMode, Vec<AgentId>)> {
    let describe = |job: &JobSpec| (job.agent_id.to_string(), job.mode, job.return_to.clone());
    routing.jobs.iter().map(describe).collect()
}

#[test]
fn a_mention_starts_a_consultation_that_returns_to_the_author() {
    let (message, job) = reply("haru", 1, &["logica"], &[]);
    let routing = route(&message, &job);
    assert_eq!(summary(&routing), vec![("logica".to_owned(), JobMode::Reply, ids(&["haru"]))]);
    assert_eq!((routing.jobs[0].depth, routing.jobs[0].root_id.clone()), (2, Some(MessageId::new("m1"))));
}

#[test]
fn only_consultable_outsiders_join() {
    let (message, job) = reply("haru", 1, &["gear", "kai"], &[]);
    let routing = route(&message, &job);
    assert_eq!(summary(&routing), vec![("gear".to_owned(), JobMode::Reply, ids(&["haru"]))]);
    assert_eq!(routing.joins, ids(&["gear"]));
    assert_eq!(routing.notices, vec![Notice::Undeliverable("カイ".to_owned())]);
}

#[test]
fn the_answer_always_returns_to_the_caller() {
    let (message, job) = reply("logica", 2, &[], &["haru"]);
    assert_eq!(summary(&route(&message, &job)), vec![("haru".to_owned(), JobMode::Return, vec![])]);
}

#[test]
fn mentioning_the_caller_is_a_return_not_a_new_consultation() {
    let (message, job) = reply("logica", 2, &["haru"], &["haru"]);
    assert_eq!(summary(&route(&message, &job)), vec![("haru".to_owned(), JobMode::Return, vec![])]);
}

#[test]
fn other_mentions_in_an_answer_become_new_consultations() {
    let (message, job) = reply("logica", 2, &["sora"], &["haru"]);
    assert_eq!(
        summary(&route(&message, &job)),
        vec![("haru".to_owned(), JobMode::Return, vec![]), ("sora".to_owned(), JobMode::Reply, ids(&["logica"])),]
    );
}

#[test]
fn returns_skip_the_author_deleted_agents_and_non_members() {
    let (message, job) = reply("logica", 2, &["logica"], &["logica", "ghost", "gear"]);
    assert_eq!(route(&message, &job), Routing::default());
}

#[test]
fn a_deep_reply_still_returns_and_starts_new_consultations() {
    for depth in [30, 100, u32::MAX] {
        let (message, job) = reply("logica", depth, &["sora"], &["haru"]);
        let routing = route(&message, &job);
        assert_eq!(
            summary(&routing),
            vec![("haru".to_owned(), JobMode::Return, vec![]), ("sora".to_owned(), JobMode::Reply, ids(&["logica"]))]
        );
        assert!(routing.jobs.iter().all(|job| job.depth == depth.saturating_add(1)));
        assert!(routing.notices.is_empty());
    }
}

#[test]
fn no_answer_returns_to_callers_with_a_note() {
    let (_, job) = reply("logica", 100, &[], &["haru"]);
    let logica = agent("logica", "expert", "ロジカ");
    let lobby = channel("c1", &["me", "haru", "logica"]);
    let agents = agents();
    let ctx =
        RoutingContext { channel: &lobby, agents: &agents, ready_backends: &[], history: ResponderHistory::default() };
    let passed = route_no_answer(&job, &logica, NoAnswer::Passed, Language::Ja, &ctx);
    assert_eq!(summary(&passed), vec![("haru".to_owned(), JobMode::Return, vec![])]);
    assert_eq!(passed.jobs[0].notes, vec!["ロジカ は回答しませんでした".to_owned()]);
    assert!(passed.jobs[0].triggers.is_empty());
    assert_eq!(passed.jobs[0].depth, 101);
    let failed = route_no_answer(&job, &logica, NoAnswer::Failed, Language::Ja, &ctx);
    assert_eq!(failed.jobs[0].notes, vec!["ロジカ は失敗しました".to_owned()]);
    let english = route_no_answer(&job, &logica, NoAnswer::Passed, Language::En, &ctx);
    assert_eq!(english.jobs[0].notes, vec!["ロジカ did not answer.".to_owned()], "注記は渡した言語の文面");

    let (_, plain) = reply("haru", 1, &[], &[]);
    assert_eq!(route_no_answer(&plain, &logica, NoAnswer::Failed, Language::Ja, &ctx), Routing::default());
}

#[test]
fn consultability_is_a_setting_of_each_agent() {
    let (message, job) = reply("haru", 1, &["kai"], &[]);
    let mut agents = agents();
    agents.iter_mut().filter(|a| a.id.as_str() == "kai").for_each(|a| a.consultable = true);
    let lobby = with_saved_roles(channel("c1", &["me", "haru"]), &agents);
    let ctx =
        RoutingContext { channel: &lobby, agents: &agents, ready_backends: &[], history: ResponderHistory::default() };
    let routing = route_reply(&message, &job, &ctx);
    assert_eq!(routing.joins, ids(&["kai"]), "consultable なら作業者テンプレートの人でも参加する");
}
