//! 実行結果の確定（アクターの中で、世代と取り消しを確かめたあとに呼ばれる）: 返答・エラーの保存と振り分け、
//! マネージャーの返答の tasks ブロックからの割り振り（delegate.rs）。

use guild_domain::agent::Agent;
use guild_domain::author::{Author, MemberId};
use guild_domain::conversation::{
    parse_mentions,
    reply::{parse_output, Reply},
    route_no_answer, route_reply, JobMode, JobSpec, NoAnswer, ResponderHistory, RoutingContext,
};
use guild_domain::delegation::{carry_subtask, plan_tasks, starts_consultation, TaskPlan};
use guild_domain::ids::{AgentId, MessageId};
use guild_domain::locale;
use guild_domain::message::{Message, MessageKind, NewMessage};

use super::ending::{Committed, Ending};
use super::request::participants;
use super::{delegate, memory, RunOutcome};
use crate::conversation::posting::{self, Origin};
use crate::error::AppResult;
use crate::services::Ports;

/// 結果を保存し、振り分けの結果と結末を返す
pub(crate) fn commit(ports: &Ports, job: &JobSpec, outcome: RunOutcome) -> AppResult<Committed> {
    let Some((agent, channel)) = participants(ports, job)? else {
        return Ok(Committed::nothing());
    };
    let agents = ports.agents.list()?;
    let ready = posting::ready_backends(ports);
    let ctx = RoutingContext {
        channel: &channel,
        agents: &agents,
        ready_backends: &ready,
        history: ResponderHistory::default(),
    };
    match outcome {
        RunOutcome::Reply(raw, usage) => commit_reply(ports, job, &agent, &raw, usage, &ctx),
        RunOutcome::Failed(message) => {
            let error = post_error(ports, job, &agent, message)?;
            Ok(no_answer(job, &agent, NoAnswer::Failed, &ctx, Ending::Failed(error)))
        }
        RunOutcome::Cancelled | RunOutcome::Skipped => Ok(Committed::nothing()),
    }
}

fn commit_reply(
    ports: &Ports,
    job: &JobSpec,
    agent: &Agent,
    raw: &str,
    mut usage: guild_domain::skill_usage::SkillUsage,
    ctx: &RoutingContext<'_>,
) -> AppResult<Committed> {
    let mut parsed = parse_output(raw, &agent.name);
    if !agent.behavior_in(ctx.channel).notify {
        parsed.retain_notify();
    }
    let ops = parsed.memory_ops.operations();
    match parsed.reply {
        Reply::Post(content) => {
            usage.declared = parsed.declared;
            let plan = parsed
                .tasks
                .filter(|_| agent.behavior_in(ctx.channel).can_delegate)
                .map(|block| plan_tasks(block, &agent.id, ctx.agents));
            let reply = build_reply(ports, job, agent, content, usage, ctx.agents);
            let committed = replied(ports, job, agent, reply, plan, ctx, ops)?;
            if let (Some(request), Ending::Replied { message, .. }) = (parsed.notify, &committed.ending) {
                super::notification::submit(ports, agent, message, &request.body);
            }
            Ok(committed)
        }
        Reply::Pass => {
            if let Err(reason) = ops {
                memory::note_unpublished(ports, job, agent, reason);
            }
            Ok(no_answer(job, agent, NoAnswer::Passed, ctx, Ending::Passed(None)))
        }
        Reply::Reaction { emoji, note } => {
            if let Some(target) = job.latest_trigger() {
                match ports.messages.react(&target.id, &MemberId::Agent(agent.id.clone()), Some(emoji), note) {
                    Ok(Some(updated)) => ports.events.message_updated(&updated),
                    Ok(None) => {}
                    Err(error) => log::error!("反応を保存できませんでした: {error}"),
                }
            }
            // 割り振り外の相談も呼び出し元に一度だけ返す。Return 自身の return_to は空。
            if job.subtask.is_some() || job.report.is_some() || job.mode == JobMode::Task || !job.return_to.is_empty() {
                Ok(no_answer(job, agent, NoAnswer::Reacted(emoji), ctx, Ending::Passed(Some(emoji.to_owned()))))
            } else {
                Ok(Committed { routing: None, ending: Ending::Reacted, delegation: None })
            }
        }
    }
}

/// 返答を投稿して振り分ける。
fn replied(
    ports: &Ports,
    job: &JobSpec,
    agent: &Agent,
    mut reply: NewMessage,
    plan: Option<TaskPlan>,
    ctx: &RoutingContext<'_>,
    ops: memory::Batch,
) -> AppResult<Committed> {
    let delegation = plan.as_ref().and_then(|plan| delegate::prepare(ports, &reply, plan));
    reply.delegation_id = delegation.as_ref().map(|d| d.id.clone());
    let (reply, saved) =
        ports.messages.publish_with_memory(reply, delegation.as_ref(), ops.as_deref().unwrap_or_default())?;
    ports.events.message_created(&reply);
    if let Some(d) = &delegation {
        ports.events.delegation_changed(d);
    }
    let origin = Origin::of(&reply);
    let wrote = ops.as_ref().is_ok_and(|ops| !ops.is_empty());
    memory::after_publish(ports, agent, &origin, ops.and(saved), wrote);
    let mut routing = route_reply(&reply, job, ctx);
    carry_subtask(job, &mut routing);
    let consulted = starts_consultation(&routing);
    if let Some(plan) = plan {
        delegate::route(&reply, plan, delegation.as_ref(), ctx, &mut routing);
    }
    let continues = consulted || delegation.is_some();
    Ok(Committed {
        routing: Some((routing, origin)),
        ending: Ending::Replied { message: reply, continues },
        delegation,
    })
}

/// 返答がなかった（[PASS]・空・失敗）ので、呼び出し元に注記つきで戻す
fn no_answer(
    job: &JobSpec,
    agent: &Agent,
    reason: NoAnswer<'_>,
    ctx: &RoutingContext<'_>,
    ending: Ending,
) -> Committed {
    let routing = job.root_id.clone().map(|root_id| {
        let mut routing = route_no_answer(job, agent, reason, locale::current(), ctx);
        carry_subtask(job, &mut routing);
        (routing, Origin { channel_id: job.channel_id.clone(), root_id, depth: job.depth })
    });
    Committed { routing, ending, delegation: None }
}

fn build_reply(
    ports: &Ports,
    job: &JobSpec,
    agent: &Agent,
    content: String,
    usage: guild_domain::skill_usage::SkillUsage,
    agents: &[Agent],
) -> NewMessage {
    let mentions: Vec<AgentId> = parse_mentions(&content, agents).into_iter().filter(|id| id != &agent.id).collect();
    let kind = if job.mode == JobMode::Autonomous { MessageKind::Autonomous } else { MessageKind::Chat };
    NewMessage { skill_usage: Some(usage), ..from_job(ports, job, agent, content, kind, mentions) }
}

/// 失敗はそのエージェント名義の kind=error の発言にする
fn post_error(ports: &Ports, job: &JobSpec, agent: &Agent, content: String) -> AppResult<Message> {
    posting::publish(ports, from_job(ports, job, agent, content, MessageKind::Error, Vec::new()))
}

/// ジョブから生まれる発言（起点・depth・返信先を引き継ぐ。自発活動なら自分が起点）
pub(super) fn from_job(
    ports: &Ports,
    job: &JobSpec,
    agent: &Agent,
    content: String,
    kind: MessageKind,
    mentions: Vec<AgentId>,
) -> NewMessage {
    let id = MessageId::new(ports.ids.new_id());
    NewMessage {
        root_id: job.root_id.clone().unwrap_or_else(|| id.clone()),
        id,
        channel_id: job.channel_id.clone(),
        author_id: Author::Agent(agent.id.clone()),
        content,
        skill_usage: None,
        attachments: Vec::new(),
        kind,
        mentions,
        reply_to_id: job.latest_trigger().map(|message| message.id.clone()),
        depth: job.depth,
        delegation_id: None,
        created_at: ports.clock.now_ms(),
    }
}
