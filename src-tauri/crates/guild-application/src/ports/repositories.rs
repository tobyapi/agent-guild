//! 永続化のポート（実装は SQLite）。

use guild_domain::agent::Agent;
use guild_domain::author::MemberId;
use guild_domain::channel::{Channel, ChannelRole};
use guild_domain::delegation::Delegation;
use guild_domain::frame::CustomFrame;
use guild_domain::ids::{AgentId, ChannelId, DelegationId, MessageId, SkillId};
use guild_domain::memory::{Op, Problem, Recall};
use guild_domain::message::{Message, MessageKind, NewMessage};
use guild_domain::profile::Profile;
use guild_domain::skill::Skill;
use guild_domain::statistics::{ChannelStatistics, RunMeasurement};

use crate::error::AppResult;

pub trait AgentRepository: Send + Sync {
    /// 削除済みを含む全エージェント（作成順）
    fn list(&self) -> AppResult<Vec<Agent>>;
    fn get(&self, id: &AgentId) -> AppResult<Option<Agent>>;
    /// 正規化した名前が削除されていない他のエージェントと重なれば Validation
    fn insert(&self, agent: &Agent) -> AppResult<()>;
    /// 設定を丸ごと置き換える（人間の編集の保存用）。前に読んだ値の一部だけを変えて書き戻すと、その間の編集を
    /// 古い値に戻してしまうので、ほかの用途には下のような、受け持つ列だけを書く操作を使う。
    /// 自発活動の記録も戻さない: 前回の時刻は agent の値を使わずに保つ。見た位置は、活動の種類と投稿先が
    /// 保存済みと同じなら保ち、どちらかを変えるなら 0 にする
    fn update(&self, agent: &Agent) -> AppResult<()>;
    /// 自発活動の記録: 前回の時刻と、seen があれば見た位置だけを書く。agent は判断に使った（先に読んだ）もの。
    /// 見た位置は活動の種類と投稿先ごとの値なので、保存済みのどちらかが agent と違えば書かない
    fn record_autonomous_run(&self, agent: &Agent, at: i64, seen: Option<i64>) -> AppResult<()>;
    /// いまその枠を選んでいるエージェントを枠なしに戻す（枠だけを書く）
    fn clear_frame(&self, frame_id: &str) -> AppResult<()>;
    /// 論理削除（deletedAt を入れる）
    fn mark_deleted(&self, id: &AgentId, deleted_at: i64) -> AppResult<()>;
}

pub trait ChannelRepository: Send + Sync {
    /// 作成順。メンバーは参加順
    fn list(&self) -> AppResult<Vec<Channel>>;
    fn get(&self, id: &ChannelId) -> AppResult<Option<Channel>>;
    fn insert(&self, channel: &Channel) -> AppResult<()>;
    /// 名前と話題を更新する
    fn update(&self, channel: &Channel) -> AppResult<()>;
    /// チャンネル・メンバー・発言を物理削除する
    fn delete(&self, id: &ChannelId) -> AppResult<()>;
    fn add_member(&self, id: &ChannelId, member: &MemberId) -> AppResult<()>;
    fn remove_member(&self, id: &ChannelId, member: &MemberId) -> AppResult<()>;
    /// 全チャンネルのメンバーから外す
    fn remove_member_everywhere(&self, member: &MemberId) -> AppResult<()>;
    /// そのチャンネルでのエージェントの役割の行を書く（あれば置き換える）。ほかのチャンネルの行は変えない
    fn set_role(&self, id: &ChannelId, role: &ChannelRole) -> AppResult<()>;
}

/// 発言の種類での絞り込み。プロンプトの履歴は、作業の途中の投稿（kind=progress）を別枠で数える（design.md §8）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MessageFilter {
    /// すべての発言
    All,
    /// 作業の途中の投稿を除く
    WithoutProgress,
    /// 作業の途中の投稿だけ
    ProgressOnly,
}

impl MessageFilter {
    /// 種類 kind の発言がこの絞り込みに合うか
    pub fn matches(self, kind: MessageKind) -> bool {
        match self {
            Self::All => true,
            Self::WithoutProgress => kind != MessageKind::Progress,
            Self::ProgressOnly => kind == MessageKind::Progress,
        }
    }
}

pub trait MessageRepository: Send + Sync {
    /// 同じ発言・メンバーの相槌を置き換える（emoji が None なら外す）。相槌を付け直した発言を返す。
    /// 対象の発言が消えていたら何もせず None
    fn react(
        &self,
        target: &MessageId,
        actor: &MemberId,
        emoji: Option<&str>,
        note: Option<&str>,
    ) -> AppResult<Option<Message>>;
    /// 保存して seq を振った発言を返す
    fn insert(&self, message: NewMessage) -> AppResult<Message> {
        self.publish(message, None)
    }
    /// Store a reply and its optional delegation in the same transaction before publishing events.
    fn publish(&self, message: NewMessage, delegation: Option<&Delegation>) -> AppResult<Message> {
        self.publish_with_memory(message, delegation, &[]).map(|(message, _)| message)
    }
    /// 外側が投稿、内側が記憶だけの成否。true は全体用ファイルの再生成が必要なとき。
    fn publish_with_memory(
        &self,
        message: NewMessage,
        delegation: Option<&Delegation>,
        ops: &[Op],
    ) -> AppResult<(Message, Result<bool, Problem>)>;
    fn recall(&self, agent: &AgentId, channel: &ChannelId, query: &str, now: i64) -> AppResult<Recall>;
    fn generated_memory(&self, agent: &AgentId) -> AppResult<String>;
    fn get(&self, id: &MessageId) -> AppResult<Option<Message>>;
    /// 人間の発言に直接返した（返信先の作者が人間の）kind=chat / kind=error の発言の、エージェントごとの最新 1 件を
    /// 新しい順で返す。channel が None なら全チャンネルから
    fn latest_human_replies(&self, channel: Option<&ChannelId>) -> AppResult<Vec<(AgentId, MessageKind)>>;
    /// A2UI 候補と、選択への返信・旧版の回答判定用の人間の投稿。seq の昇順。
    fn list_choice_activity(
        &self,
        before_seq: Option<i64>,
        legacy_before_ms: i64,
        limit: usize,
    ) -> AppResult<Vec<Message>>;
    /// 選択への返信を一度だけ保存する。既存の回答は false、質問者が参加していなければ None。
    fn publish_choice_answer(&self, message: NewMessage, question: &MessageId) -> AppResult<Option<(Message, bool)>>;
    /// その発言に返信したシステムの発言があるか（更新ボタンの完了の印）
    fn has_system_reply(&self, message: &Message) -> AppResult<bool>;
    /// filter に合う発言のうち、seq が before_seq より小さい最新 limit 件を、seq の昇順で返す
    fn list(
        &self,
        channel: &ChannelId,
        filter: MessageFilter,
        before_seq: Option<i64>,
        limit: usize,
    ) -> AppResult<Vec<Message>>;
    /// 起点が roots のどれかの発言（それらの会話の発言）で filter に合うもののうち最新 limit 件を、seq の昇順で返す
    fn list_in_conversations(
        &self,
        channel: &ChannelId,
        roots: &[MessageId],
        filter: MessageFilter,
        limit: usize,
    ) -> AppResult<Vec<Message>>;
}

pub trait SkillRepository: Send + Sync {
    /// 名前順
    fn list_for_agent(&self, agent: &AgentId) -> AppResult<Vec<Skill>>;
    fn get(&self, id: &SkillId) -> AppResult<Option<Skill>>;
    /// (agent_id, name) が他のスキルと重なれば Conflict
    fn upsert(&self, skill: &Skill) -> AppResult<()>;
    fn delete(&self, id: &SkillId) -> AppResult<()>;
    fn delete_for_agent(&self, agent: &AgentId) -> AppResult<()>;
}

/// 割り振り（サブタスクを含む）
pub trait DelegationRepository: Send + Sync {
    fn insert(&self, delegation: &Delegation) -> AppResult<()>;
    /// 状態・サブタスクの状態と結果・まとめの発言・更新日時を書き換える
    fn update(&self, delegation: &Delegation) -> AppResult<()>;
    fn get(&self, id: &DelegationId) -> AppResult<Option<Delegation>>;
    /// そのチャンネルの割り振りを createdAt の昇順で（新しい方から limit 件）
    fn list(&self, channel: &ChannelId, limit: usize) -> AppResult<Vec<Delegation>>;
    /// running / reporting の割り振りを、未決着のサブタスクごと cancelled にする（起動時。実行中のジョブは残っていない）。
    /// 打ち切った数を返す
    fn cancel_unfinished(&self, now: i64) -> AppResult<usize>;
}

pub trait StatisticsRepository: Send + Sync {
    fn record_run(&self, run: &RunMeasurement) -> AppResult<()>;
    fn for_channel(&self, channel: &ChannelId) -> AppResult<ChannelStatistics>;
}

/// Job-level cutoff is independent of immutable message snapshots.
pub trait SkillRecordRepository: Send + Sync {
    fn truncate(&self, job_id: &str, channel: &ChannelId) -> AppResult<()>;
    fn is_truncated(&self, job_id: &str) -> AppResult<bool>;
}

pub trait ProfileRepository: Send + Sync {
    /// 未設定なら既定のプロフィール
    fn get(&self) -> AppResult<Profile>;
    fn set(&self, profile: &Profile) -> AppResult<()>;
    /// いまその枠を選んでいれば枠なしに戻す（枠だけを書く）
    fn clear_frame(&self, frame_id: &str) -> AppResult<()>;
}

/// 生成したアイコンの枠（ギルドのデータ）
pub trait FrameRepository: Send + Sync {
    /// 作成順
    fn list(&self) -> AppResult<Vec<CustomFrame>>;
    fn get(&self, id: &str) -> AppResult<Option<CustomFrame>>;
    fn insert(&self, frame: &CustomFrame) -> AppResult<()>;
    fn delete(&self, id: &str) -> AppResult<()>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InterruptedJob {
    pub channel_id: ChannelId,
    pub root_id: MessageId,
    pub depth: u32,
    pub agent_id: AgentId,
}

pub trait GuildStateRepository: Send + Sync {
    fn seeded(&self) -> AppResult<bool>;
    fn guild(&self) -> AppResult<guild_domain::guild::GuildProfile>;
    fn save_guild(&self, guild: &guild_domain::guild::GuildProfile) -> AppResult<()>;
    fn interrupted_jobs(&self) -> AppResult<Vec<InterruptedJob>>;
    fn replace_interrupted(&self, jobs: &[InterruptedJob]) -> AppResult<()>;
    fn claim_notification(&self, message: &str) -> AppResult<bool>;
}
