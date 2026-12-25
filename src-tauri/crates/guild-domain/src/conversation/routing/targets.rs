//! 振り分けの宛先の選び方: メンションなしで答える人・戻す相手・新しい相談の相手。

use super::{Notice, Routing, RoutingContext};
use crate::agent::{Agent, UnmentionedPolicy};
use crate::conversation::job::{JobMode, JobSpec};
use crate::ids::AgentId;
use crate::message::Message;

/// メンションなしの人間の発言に答える 1 人。チャンネルにいてバックエンドが ready のエージェントを
/// unmentioned で lead → answer → fallback の段に分け、人がいる最初の段から pick で選ぶ
pub(super) fn default_responder<'a>(ctx: &RoutingContext<'a>) -> Option<&'a Agent> {
    let eligible: Vec<&'a Agent> = ctx
        .agents
        .iter()
        .filter(|agent| agent.is_active() && ctx.channel.has_agent(&agent.id))
        .filter(|agent| ctx.ready_backends.contains(&agent.backend))
        .collect();
    [UnmentionedPolicy::Lead, UnmentionedPolicy::Answer, UnmentionedPolicy::Fallback]
        .into_iter()
        .map(|policy| {
            eligible.iter().copied().filter(|a| a.behavior_in(ctx.channel).unmentioned == policy).collect::<Vec<_>>()
        })
        .find(|tier| !tier.is_empty())
        .and_then(|tier| pick(&tier, ctx))
}

/// 段の中の 1 人: (1) このチャンネルで人間に最も新しく直接返した人（最新の直接の返事が失敗の人は除く）
/// (2) いなければ全チャンネルで同じ条件 (3) それもいなければ作成が一番古い人（直近に失敗した人は後回し）
fn pick<'a>(tier: &[&'a Agent], ctx: &RoutingContext<'a>) -> Option<&'a Agent> {
    let history = ctx.history;
    let in_tier = |id: &AgentId| tier.iter().copied().find(|agent| &agent.id == id);
    let recent =
        history.here.answered.iter().find_map(in_tier).or_else(|| {
            history.anywhere.answered.iter().filter(|id| !history.here.failed.contains(id)).find_map(in_tier)
        });
    recent.or_else(|| {
        let failed =
            |agent: &&Agent| history.here.failed.contains(&agent.id) || history.anywhere.failed.contains(&agent.id);
        tier.iter().copied().min_by_key(|agent| (failed(agent), agent.created_at))
    })
}

/// 戻す相手: returnTo のうち、自分・削除済み・チャンネル外を除く
pub(super) fn returnable<'a>(job: &JobSpec, author: &AgentId, ctx: &RoutingContext<'a>) -> Vec<&'a Agent> {
    job.return_to
        .iter()
        .filter(|id| *id != author)
        .filter_map(|id| active(ctx, id))
        .filter(|agent| ctx.channel.has_agent(&agent.id))
        .collect()
}

/// 新しい相談: メンバーなら reply ジョブ（returnTo = 発言者）。メンバーでなければ、
/// consultable なエージェントだけ自動で参加させ、そうでなければ「届きませんでした」と知らせる
pub(super) fn consult(
    routing: &mut Routing,
    id: &AgentId,
    author: &AgentId,
    reply: &Message,
    ctx: &RoutingContext<'_>,
) {
    let Some(agent) = active(ctx, id) else {
        return;
    };
    let member = ctx.channel.has_agent(id);
    if !member && !agent.behavior_in(ctx.channel).consultable {
        routing.notices.push(Notice::Undeliverable(agent.name.clone()));
        return;
    }
    if !member {
        routing.joins.push(id.clone());
    }
    routing.jobs.push(JobSpec::respond(id.clone(), reply, JobMode::Reply, vec![author.clone()]));
}

/// 削除されていないエージェント
pub(super) fn active<'a>(ctx: &RoutingContext<'a>, id: &AgentId) -> Option<&'a Agent> {
    ctx.agents.iter().find(|agent| &agent.id == id && agent.is_active())
}
