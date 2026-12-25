//! 会話の振り分け（design.md §7）。純粋関数で、参加させる相手・積むジョブ・出すお知らせを返すだけ。

mod targets;

use super::job::{JobMode, JobSpec};
use super::notices;
use crate::agent::Agent;
use crate::channel::Channel;
use crate::ids::AgentId;
use crate::locale::Language;
use crate::message::{Message, MessageKind};

/// 振り分けに必要な状況
#[derive(Debug, Clone, Copy)]
pub struct RoutingContext<'a> {
    pub channel: &'a Channel,
    /// 全エージェント（削除済みを含んでよい）
    pub agents: &'a [Agent],
    /// status が ready のバックエンドの ID
    pub ready_backends: &'a [String],
    /// 人間の発言に直接返した記録（メンションなしの発言に答える 1 人を選ぶのに使う）
    pub history: ResponderHistory<'a>,
}

/// ある範囲（1 チャンネル・全チャンネル）での、人間の発言に直接返した記録。
/// 数えるのは、返信先の作者が人間の kind=chat / kind=error の発言だけ（相談の返事・自発活動・return のまとめは入らない）
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DirectReplies {
    /// 最新の直接の返事が chat だった人（その返事が新しい順）
    pub answered: Vec<AgentId>,
    /// 最新の直接の返事が error だった人（飛ばす）
    pub failed: Vec<AgentId>,
}

impl DirectReplies {
    /// 何もない記録
    pub const NONE: Self = Self { answered: Vec::new(), failed: Vec::new() };

    /// rows は（発言者・種類）の新しい順。人ごとに最初に出た 1 件（＝最新）で決め、chat / error 以外は数えない
    pub fn from_latest(rows: impl IntoIterator<Item = (AgentId, MessageKind)>) -> Self {
        let mut replies = Self::default();
        for (agent, kind) in rows {
            if replies.answered.contains(&agent) || replies.failed.contains(&agent) {
                continue;
            }
            match kind {
                MessageKind::Chat => replies.answered.push(agent),
                MessageKind::Error => replies.failed.push(agent),
                _ => {}
            }
        }
        replies
    }
}

static NO_DIRECT_REPLIES: DirectReplies = DirectReplies::NONE;

/// 窓口を選ぶ手がかり: まずこのチャンネル、なければ全チャンネル
#[derive(Debug, Clone, Copy)]
pub struct ResponderHistory<'a> {
    pub here: &'a DirectReplies,
    pub anywhere: &'a DirectReplies,
}

impl Default for ResponderHistory<'_> {
    fn default() -> Self {
        Self { here: &NO_DIRECT_REPLIES, anywhere: &NO_DIRECT_REPLIES }
    }
}

/// 振り分けで出すシステム発言
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Notice {
    /// メンションなしの人間の発言に答えられるエージェントがいない
    NoResponder,
    /// メンションされた相手（名前）がチャンネルにおらず、自動参加もしない
    Undeliverable(String),
    /// tasks ブロックの割り振れなかった名前（見つからない・削除済み・自分自身）
    Unassignable(Vec<String>),
    /// サブタスクの上限を超えて飛ばした担当者の名前
    TooManyTasks(Vec<String>),
}

impl Notice {
    /// その言語の文面（作った時点の言語で保存する）
    pub fn text(&self, language: Language) -> String {
        match self {
            Self::NoResponder => notices::no_responder(language).to_owned(),
            Self::Undeliverable(name) => notices::undeliverable(language, name),
            Self::Unassignable(names) => notices::unassignable(language, names),
            Self::TooManyTasks(names) => notices::too_many_tasks(language, names),
        }
    }
}

/// 振り分けの結果。呼び出し側は joins を参加させて「参加しました」を出し、notices を出してから jobs を積む
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Routing {
    pub joins: Vec<AgentId>,
    pub jobs: Vec<JobSpec>,
    pub notices: Vec<Notice>,
}

/// 返答がなかった理由（§7-3）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoAnswer<'a> {
    /// [PASS] や空の返答
    Passed,
    /// 返答義務がある相談での相槌
    Reacted(&'a str),
    /// 失敗・時間切れ
    Failed,
}

/// §7-1: 人間の発言。メンションがあれば呼ばれた全員（チャンネル外なら設定に関係なく参加させる）、
/// なければ答えられる人のうち 1 人だけ（lead の段、いなければ answer、それもいなければ fallback の段から。
/// 選び方は targets::default_responder）
pub fn route_human_message(message: &Message, ctx: &RoutingContext<'_>) -> Routing {
    let mut routing = Routing::default();
    if !message.kind.is_routable() {
        return routing;
    }
    if message.mentions.is_empty() {
        match targets::default_responder(ctx) {
            Some(agent) => routing.jobs.push(JobSpec::respond(agent.id.clone(), message, JobMode::Reply, Vec::new())),
            None => routing.notices.push(Notice::NoResponder),
        }
        return routing;
    }
    for agent in message.mentions.iter().filter_map(|id| targets::active(ctx, id)) {
        if !ctx.channel.has_agent(&agent.id) {
            routing.joins.push(agent.id.clone());
        }
        routing.jobs.push(JobSpec::respond(agent.id.clone(), message, JobMode::Reply, Vec::new()));
    }
    routing
}

/// §7-2: エージェントの返答 reply（job から生まれた）。returnTo の相手には必ず return ジョブを積み
/// （その相手へのメンションは返却とみなす）、それ以外のメンションは新しい相談にする
pub fn route_reply(reply: &Message, job: &JobSpec, ctx: &RoutingContext<'_>) -> Routing {
    let mut routing = Routing::default();
    let Some(author) = reply.author_id.agent_id() else {
        return routing;
    };
    if !reply.kind.is_routable() {
        return routing;
    }
    for caller in targets::returnable(job, author, ctx) {
        routing.jobs.push(JobSpec::respond(caller.id.clone(), reply, JobMode::Return, Vec::new()));
    }
    for id in reply.mentions.iter().filter(|id| *id != author && !job.return_to.contains(id)) {
        targets::consult(&mut routing, id, author, reply, ctx);
    }
    routing
}

/// §7-3: returnTo を持つジョブが返答なしで終わったら、注記（language の文面）つきで呼び出し元に戻す
pub fn route_no_answer(
    job: &JobSpec,
    author: &Agent,
    reason: NoAnswer<'_>,
    language: Language,
    ctx: &RoutingContext<'_>,
) -> Routing {
    let note = match reason {
        NoAnswer::Passed => notices::did_not_answer(language, &author.name),
        NoAnswer::Reacted(emoji) => notices::reacted(language, &author.name, emoji),
        NoAnswer::Failed => notices::failed(language, &author.name),
    };
    let jobs = targets::returnable(job, &author.id, ctx)
        .into_iter()
        .map(|caller| JobSpec {
            agent_id: caller.id.clone(),
            channel_id: job.channel_id.clone(),
            mode: JobMode::Return,
            triggers: Vec::new(),
            return_to: Vec::new(),
            depth: job.depth.saturating_add(1),
            root_id: job.root_id.clone(),
            notes: vec![note.clone()],
            subtask: None,
            report: None,
        })
        .collect();
    Routing { jobs, ..Routing::default() }
}
