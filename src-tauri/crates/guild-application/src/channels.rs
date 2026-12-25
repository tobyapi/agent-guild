//! チャンネルのユースケース: 作成・更新・削除・メンバーの追加と除外。

use guild_domain::agent::{assigned_channel_role, find_role_card};
use guild_domain::author::MemberId;
use guild_domain::channel::{
    normalize_channel_icon, normalize_channel_name, normalize_channel_topic, normalize_members, Channel, ChannelRole,
};
use guild_domain::conversation::notices;
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::locale;
use guild_domain::statistics::ChannelStatistics;

use crate::conversation::{posting, ConversationService};
use crate::error::{subject, AppError, AppResult};
use crate::services::Ports;

/// 人間が決めるチャンネルの見出し（正規化する前の入力）
struct ChannelFields<'a> {
    name: &'a str,
    topic: &'a str,
    icon: &'a str,
}

#[derive(Clone)]
pub struct ChannelService {
    ports: Ports,
    conversation: ConversationService,
}

impl ChannelService {
    pub fn new(ports: Ports, conversation: ConversationService) -> Self {
        Self { ports, conversation }
    }

    pub fn statistics(&self, id: &ChannelId) -> AppResult<ChannelStatistics> {
        posting::require_channel(&self.ports, id)?;
        self.ports.statistics.for_channel(id)
    }

    /// 人間は常にメンバーに入る。icon は絵文字1つ（空なら # を出す）
    pub fn create(&self, name: &str, topic: &str, icon: &str, member_ids: &[MemberId]) -> AppResult<Channel> {
        self.create_with_lobby(ChannelFields { name, topic, icon }, member_ids, false)
    }

    /// ロビーはアイコンなし（# を出す）で作る
    pub fn create_lobby(&self, name: &str, topic: &str, member_ids: &[MemberId]) -> AppResult<Channel> {
        self.create_with_lobby(ChannelFields { name, topic, icon: "" }, member_ids, true)
    }

    fn create_with_lobby(
        &self,
        fields: ChannelFields<'_>,
        member_ids: &[MemberId],
        is_lobby: bool,
    ) -> AppResult<Channel> {
        let members = normalize_members(member_ids);
        for member in &members {
            if let MemberId::Agent(id) = member {
                self.require_agent(id)?;
            }
        }
        let channel = Channel {
            history_after_seq: 0,
            guard_old_roots: false,
            is_lobby,
            id: ChannelId::new(self.ports.ids.new_id()),
            name: normalize_channel_name(fields.name)?,
            topic: normalize_channel_topic(fields.topic)?,
            icon: normalize_channel_icon(fields.icon)?,
            member_ids: members,
            created_at: self.ports.clock.now_ms(),
            roles: self.roles_from_lobby()?,
        };
        self.ports.channels.insert(&channel)?;
        self.ports.events.state_changed();
        Ok(channel)
    }

    /// 新しいチャンネルの役割は、各メンバーのロビーの行（役割と3つのスイッチ・通知）を写す。
    /// ロビーに行のない人（とロビーがまだない場合）は、ロビーでの動きと同じ本人の既定
    fn roles_from_lobby(&self) -> AppResult<Vec<ChannelRole>> {
        let channels = self.ports.channels.list()?;
        let lobby = channels.iter().find(|channel| channel.is_lobby);
        Ok(self
            .ports
            .agents
            .list()?
            .iter()
            .filter(|agent| agent.is_active())
            .map(|agent| {
                lobby
                    .and_then(|lobby| lobby.role_of(&agent.id))
                    .cloned()
                    .unwrap_or_else(|| agent.default_channel_role())
            })
            .collect())
    }

    pub fn update(&self, id: &ChannelId, name: &str, topic: &str, icon: &str) -> AppResult<Channel> {
        let mut channel = posting::require_channel(&self.ports, id)?;
        channel.name = normalize_channel_name(name)?;
        channel.topic = normalize_channel_topic(topic)?;
        channel.icon = normalize_channel_icon(icon)?;
        self.ports.channels.update(&channel)?;
        self.ports.events.state_changed();
        Ok(channel)
    }

    /// 停止と同じ処理（終端を待つ）のあと、チャンネル・メンバー・発言を物理削除する
    pub async fn delete(&self, id: &ChannelId) -> AppResult<()> {
        posting::require_channel(&self.ports, id)?;
        self.conversation.discard_channel(id).await;
        self.ports.channels.delete(id)?;
        if let Err(error) = self.ports.attachments.delete_channel(id) {
            log::warn!("チャンネルの画像を消せませんでした: {error}");
        }
        self.ports.events.state_changed();
        Ok(())
    }

    /// エージェントを参加させ「{名前} がチャンネルに参加しました」を出す（参加済みなら何もしない）
    pub fn add_member(&self, channel_id: &ChannelId, member: &MemberId) -> AppResult<()> {
        let channel = posting::require_channel(&self.ports, channel_id)?;
        let MemberId::Agent(agent_id) = member else {
            return Ok(());
        };
        let name = self.require_agent(agent_id)?;
        if channel.has_member(member) {
            return Ok(());
        }
        self.ports.channels.add_member(channel_id, member)?;
        posting::post_system(&self.ports, channel_id, &notices::joined(locale::current(), &name))?;
        self.ports.events.state_changed();
        Ok(())
    }

    /// そのチャンネルでの待機を除き、実行中なら中断してからメンバーから外す（人間は外せない）
    pub async fn remove_member(&self, channel_id: &ChannelId, member: &MemberId) -> AppResult<()> {
        posting::require_channel(&self.ports, channel_id)?;
        let MemberId::Agent(agent_id) = member else {
            return Err(AppError::validation(locale::pick([
                "人間はチャンネルから外せません",
                "The human cannot be removed from a channel",
                "不能将人类移出频道",
                "無法將人類移出頻道",
                "사람은 채널에서 제외할 수 없습니다",
            ])));
        };
        self.conversation.remove_member(channel_id, agent_id).await;
        self.ports.channels.remove_member(channel_id, member)?;
        self.ports.events.state_changed();
        Ok(())
    }

    /// そのチャンネルでのエージェントの役割を変える（role は役割カードの名前。None は役割なし＝全部オフの行）。
    /// スイッチと通知は役割の既定にそろえる。ほかのチャンネルの行は変えない
    pub fn set_role(&self, channel_id: &ChannelId, agent_id: &AgentId, role: Option<&str>) -> AppResult<Channel> {
        posting::require_channel(&self.ports, channel_id)?;
        self.require_agent(agent_id)?;
        let card = match role.map(str::trim).filter(|name| !name.is_empty()) {
            Some(name) => Some(find_role_card(name).ok_or_else(|| {
                AppError::validation(locale::pick([
                    "その役割はありません",
                    "No such role",
                    "没有这个角色",
                    "沒有這個角色",
                    "그런 역할은 없습니다",
                ]))
            })?),
            None => None,
        };
        self.ports.channels.set_role(channel_id, &assigned_channel_role(agent_id.clone(), card))?;
        self.ports.events.state_changed();
        posting::require_channel(&self.ports, channel_id)
    }

    /// 削除されていないエージェントの名前
    fn require_agent(&self, id: &AgentId) -> AppResult<String> {
        self.ports
            .agents
            .get(id)?
            .filter(|agent| agent.is_active())
            .map(|agent| agent.name)
            .ok_or(AppError::NotFound(subject::agent()))
    }
}
