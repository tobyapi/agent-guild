//! 会話の入口（design.md §6・§7・§9）: 人間の発言の受け付け・停止・削除に伴う中断・ジョブの投入・割り振りの一覧。
//! 実行の管理は dispatcher（単一タスクのアクター）、1ジョブの実行は executor が持つ。

mod activity;
mod attachments;
mod choices;
mod cli_update;
mod dispatcher;
mod executor;
mod interrupted;
pub(crate) mod posting;
mod reactions;

use std::sync::Arc;

use guild_domain::activity::ActivityState;
use guild_domain::attachment::{Attachment, NewAttachment};
use guild_domain::author::Author;
use guild_domain::conversation::{
    parse_mentions, route_human_message, DirectReplies, JobSpec, ResponderHistory, RoutingContext,
};
use guild_domain::delegation::Delegation;
use guild_domain::ids::{AgentId, AttachmentId, ChannelId, MessageId};
use guild_domain::message::{normalize_human_content, Message, MessageKind};
use guild_domain::operation_approval::{ApprovalDecision, OperationApproval};

use guild_domain::run_limits::RunLimits;

use crate::error::AppResult;
use crate::maintenance::Maintenance;
use crate::ports::{MessageFilter, SettingsStore};
use crate::services::Ports;
use dispatcher::DispatcherHandle;
use posting::Origin;

/// list_messages の既定件数と上限
pub const MESSAGE_PAGE_DEFAULT: u32 = 50;
pub const MESSAGE_PAGE_MAX: u32 = 200;
/// list_delegations の上限（新しい方から）
pub const DELEGATION_LIST_MAX: usize = 200;

#[derive(Clone)]
pub struct ConversationService {
    ports: Ports,
    dispatcher: DispatcherHandle,
    maintenance: Maintenance,
    /// CLI の更新は1つずつ
    cli_update: Arc<tokio::sync::Mutex<()>>,
}

impl ConversationService {
    /// アクターを起動する（Spawner でタスクを作る）。前回の起動で終わらなかった割り振りは、進めるジョブが
    /// 残っていないので打ち切り、終了で中断された返答は会話ごとに知らせる
    pub fn new(ports: Ports, maintenance: Maintenance, settings: Arc<dyn SettingsStore>) -> Self {
        match ports.delegations.cancel_unfinished(ports.clock.now_ms()) {
            Ok(0) => {}
            Ok(count) => log::info!("前回の起動で終わらなかった割り振りを{count}件打ち切りました"),
            Err(error) => log::warn!("終わらなかった割り振りを打ち切れませんでした: {error}"),
        }
        interrupted::announce(&ports);
        let dispatcher = dispatcher::start(ports.clone(), settings);
        Self { ports, dispatcher, maintenance, cli_update: Arc::default() }
    }

    pub async fn run_limits(&self) -> AppResult<RunLimits> {
        self.dispatcher.run_limits().await
    }

    pub async fn set_run_limits(&self, limits: RunLimits) -> AppResult<()> {
        limits.validate()?;
        self.dispatcher.set_run_limits(limits).await
    }

    /// 人間の発言（と添えた画像）を保存して message-created を出し、振り分けを始める
    pub fn send_human_message(
        &self,
        channel_id: &ChannelId,
        content: &str,
        images: &[NewAttachment],
    ) -> AppResult<Message> {
        self.maintenance.ensure_available()?;
        let content = normalize_human_content(content, !images.is_empty())?;
        let channel = posting::require_channel(&self.ports, channel_id)?;
        let agents = self.ports.agents.list()?;
        let mentions = parse_mentions(&content, &agents);
        let mut new = posting::new_root(&self.ports, channel_id, Author::Human, content, MessageKind::Chat, mentions);
        new.attachments = attachments::store(&self.ports, channel_id, images)?;
        let message = posting::publish(&self.ports, new)?;
        let ready = posting::ready_backends(&self.ports);
        // 窓口を選ぶ手がかりは、メンションなしの発言のときだけ読む
        let (here, anywhere) = if message.mentions.is_empty() {
            (self.direct_replies(Some(channel_id)), self.direct_replies(None))
        } else {
            (DirectReplies::NONE, DirectReplies::NONE)
        };
        let history = ResponderHistory { here: &here, anywhere: &anywhere };
        let ctx = RoutingContext { channel: &channel, agents: &agents, ready_backends: &ready, history };
        self.dispatcher.dispatch(route_human_message(&message, &ctx), Origin::of(&message));
        Ok(message)
    }

    /// 人間に直接返した記録。読めなければ記録なし（作成が一番古い人が答える）として進める
    fn direct_replies(&self, channel: Option<&ChannelId>) -> DirectReplies {
        match self.ports.messages.latest_human_replies(channel) {
            Ok(rows) => DirectReplies::from_latest(rows),
            Err(error) => {
                log::warn!("人間に直接返した記録を読めませんでした: {error}");
                DirectReplies::NONE
            }
        }
    }

    /// 発言に添えたもののメタデータと中身
    pub fn attachment(&self, message_id: &MessageId, attachment_id: &AttachmentId) -> AppResult<(Attachment, Vec<u8>)> {
        attachments::read(&self.ports, message_id, attachment_id)
    }

    /// 発言に添えたファイルを OS のファイラで表示する
    pub fn reveal_attachment(&self, message_id: &MessageId, attachment_id: &AttachmentId) -> AppResult<()> {
        attachments::reveal(&self.ports, message_id, attachment_id)
    }

    /// seq の昇順。limit の既定は50、上限は200
    pub fn list_messages(
        &self,
        channel_id: &ChannelId,
        before_seq: Option<i64>,
        limit: Option<u32>,
    ) -> AppResult<Vec<Message>> {
        posting::require_channel(&self.ports, channel_id)?;
        let limit = limit.unwrap_or(MESSAGE_PAGE_DEFAULT).clamp(1, MESSAGE_PAGE_MAX);
        self.ports.messages.list(channel_id, MessageFilter::All, before_seq, limit as usize)
    }

    /// ジョブの打切り状態だけを取得する。保存済み投稿は書き換えない。
    pub fn skill_record_truncated(&self, message_id: &MessageId) -> AppResult<bool> {
        let Some(message) = self.ports.messages.get(message_id)? else { return Ok(false) };
        let Some(run_id) = message.skill_usage.as_ref().and_then(|usage| usage.run_id.as_deref()) else {
            return Ok(false);
        };
        self.ports.skill_records.is_truncated(run_id)
    }

    /// そのチャンネルの割り振り（createdAt の昇順。新しい方から最大200件）
    pub fn list_delegations(&self, channel_id: &ChannelId) -> AppResult<Vec<Delegation>> {
        posting::require_channel(&self.ports, channel_id)?;
        self.ports.delegations.list(channel_id, DELEGATION_LIST_MAX)
    }

    pub async fn list_operation_approvals(&self, channel: ChannelId) -> Vec<OperationApproval> {
        self.dispatcher.list_approvals(channel).await
    }

    pub async fn respond_to_operation_approval(
        &self,
        channel: ChannelId,
        request_id: String,
        decision: ApprovalDecision,
    ) -> AppResult<bool> {
        self.maintenance.ensure_available()?;
        Ok(self.dispatcher.decide_approval(channel, request_id, decision).await)
    }

    /// 単独のシステム発言を出す（初期データの歓迎など）
    pub fn post_system(&self, channel_id: &ChannelId, content: &str) -> AppResult<Message> {
        posting::post_system(&self.ports, channel_id, content)
    }

    /// 待機を破棄し、実行中を中断し、割り振りを打ち切って、その終端を待ってから「停止しました」を出す
    pub async fn stop(&self, channel_id: &ChannelId) -> AppResult<()> {
        posting::require_channel(&self.ports, channel_id)?;
        self.dispatcher.stop(channel_id, true).await;
        Ok(())
    }

    /// チャンネルを消す前に止める（お知らせは出さない）
    pub async fn discard_channel(&self, channel_id: &ChannelId) {
        self.dispatcher.stop(channel_id, false).await;
    }

    /// 全チャンネルを止めて終端を待つ（保存先の変更用）
    pub async fn stop_all(&self) {
        self.dispatcher.stop_all().await;
    }

    /// 削除されたエージェントの待機を全チャンネルから除き、実行中なら中断する（結果は捨てる）
    pub async fn remove_agent(&self, agent: &AgentId) {
        self.dispatcher.remove_agent(agent, None).await;
    }

    /// チャンネルから外したエージェントの、そのチャンネルでの待機と実行を取り消す
    pub async fn remove_member(&self, channel_id: &ChannelId, agent: &AgentId) {
        self.dispatcher.remove_agent(agent, Some(channel_id)).await;
    }

    /// ジョブを積む（同じチャンネル×エージェントの待機ジョブには合流する）
    pub fn enqueue(&self, jobs: Vec<JobSpec>) {
        self.dispatcher.enqueue(jobs);
    }

    /// 自発活動を積む。そのエージェントがどこかで待機・実行中なら積まずに false
    pub async fn enqueue_autonomous(&self, job: JobSpec) -> bool {
        self.dispatcher.enqueue_autonomous(job).await
    }

    /// いまの実行状況
    pub fn activity(&self) -> ActivityState {
        self.dispatcher.activity()
    }
}
