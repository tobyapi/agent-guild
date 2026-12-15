//! 実行結果の確定（アクターの中で、世代と取り消しを確かめたあとに呼ばれる）: 返答・エラーの保存と振り分け、
//! マネージャーの返答の tasks ブロックからの割り振り（delegate.rs）。

use guild_domain::agent::Agent;
use guild_domain::author::Author;
use guild_domain::conversation::{
    format_reply, parse_mentions, route_no_answer, route_reply, JobMode, JobSpec, NoAnswer, RoutingContext,
};
use guild_domain::delegation::{carry_subtask, parse_tasks, starts_consultation};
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
    let ctx = RoutingContext { channel: &channel, agents: &agents, ready_backends: &ready };
    match outcome {
        RunOutcome::Reply(raw, usage, writable) => commit_reply(ports, job, &agent, &raw, usage, &ctx, writable),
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
    writable: bool,
) -> AppResult<Committed> {
    let (visible, ops) = guild_domain::memory::separate(raw, &agent.name);
    let (body, names) = guild_domain::skill_usage::declaration(&visible);
    // 壊れた記憶を除いて初めて末尾になった申告・通知を有効にしない。
    let original = ops.is_err().then(|| guild_domain::skill_usage::declaration(raw));
    let notify_allowed =
        original.as_ref().is_none_or(|(text, _)| guild_domain::desktop_notification::extract(text).is_some());
    usage.declared = original.map_or(names, |(_, declared)| declared);
    let request = (notify_allowed && guild_domain::agent::role_can_notify(&agent.tags))
        .then(|| guild_domain::desktop_notification::extract(&body))
        .flatten();
    let text = request.as_ref().map_or(body.as_str(), |(text, _)| *text);
    match format_reply(text, &agent.name) {
        Some(content) => {
            let ops = memory::authorize(ports, agent, writable, ops);
            let committed = replied(ports, job, agent, content, usage, ctx, ops)?;
            if let (Some((_, request)), Ending::Replied { message, .. }) = (request, &committed.ending) {
                super::notification::submit(ports, agent, message, &request.body);
            }
            Ok(committed)
        }
        None => {
            if let Err(reason) = ops {
                memory::note_unpublished(ports, job, agent, reason);
            }
            Ok(no_answer(job, agent, NoAnswer::Passed, ctx, Ending::Passed))
        }
    }
}

/// 返答を投稿して振り分ける。canDelegate のエージェントの tasks ブロックは割り振りにする
fn replied(
    ports: &Ports,
    job: &JobSpec,
    agent: &Agent,
    content: String,
    usage: guild_domain::skill_usage::SkillUsage,
    ctx: &RoutingContext<'_>,
    ops: memory::Batch,
) -> AppResult<Committed> {
    let plan = if agent.behavior().can_delegate { parse_tasks(&content, &agent.id, ctx.agents) } else { None };
    let mut reply = build_reply(ports, job, agent, content, usage, ctx.agents);
    let delegation = plan.as_ref().and_then(|plan| delegate::prepare(ports, &reply, plan));
    reply.delegation_id = delegation.as_ref().map(|d| d.id.clone());
    let (reply, saved) =
        ports.messages.publish_with_memory(reply, delegation.as_ref(), ops.as_deref().unwrap_or_default())?;
    ports.events.message_created(&reply);
    if let Some(d) = &delegation {
        ports.events.delegation_changed(d);
    }
    let origin = Origin::of(&reply);
    memory::after_publish(ports, agent, &origin, ops.and(saved));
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
fn no_answer(job: &JobSpec, agent: &Agent, reason: NoAnswer, ctx: &RoutingContext<'_>, ending: Ending) -> Committed {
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
