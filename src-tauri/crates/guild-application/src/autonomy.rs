//! 自発活動のユースケース（design.md §10）: 30秒ごとの tick と「今すぐ動いてもらう」。
//! 予定は保存した前回の時刻から決める（再起動しても変わらない）。前回見たときから何も変わっていなければ、
//! 同じ発言を読み直させない（空振りさせない）。

use guild_domain::agent::Agent;
use guild_domain::autonomy::{autonomy_channel, is_autonomy_due, AutonomyMode, CONSOLIDATION_MIN};
use guild_domain::channel::Channel;
use guild_domain::conversation::JobSpec;
use guild_domain::ids::AgentId;
use guild_domain::locale;
use guild_domain::memory::MERGE_SOURCES;

use crate::conversation::ConversationService;
use crate::error::{subject, AppError, AppResult};
use crate::maintenance::Maintenance;
use crate::ports::MessageFilter;
use crate::services::Ports;

/// 変化を探す範囲（最新からの発言の数）
const RECENT_MESSAGES: usize = 30;

#[derive(Clone)]
pub struct AutonomyService {
    ports: Ports,
    conversation: ConversationService,
    maintenance: Maintenance,
    /// アプリの起動時刻（一度も動いていないエージェントの基準と、起動直後の猶予に使う）
    started_at: i64,
}

/// 今回の自発活動の材料: 動かす価値があるか（work）と、見た位置（次回、変化の有無を比べる）
struct Outlook {
    work: bool,
    mark: i64,
}

impl AutonomyService {
    pub fn new(ports: Ports, conversation: ConversationService, maintenance: Maintenance, started_at: i64) -> Self {
        Self { ports, conversation, maintenance, started_at }
    }

    /// 期限が来たエージェントの自発活動を積み、積んだ数を返す。
    /// どこかで待機・実行中のエージェントには積まない。積んだら lastAutonomousAt を更新する。
    /// 前回から何も変わっていなければ積まずに、次の予定まで待つ
    pub async fn tick(&self, now_ms: i64) -> AppResult<usize> {
        if self.maintenance.is_active() {
            return Ok(0);
        }
        let channels = self.ports.channels.list()?;
        let mut queued = 0;
        for agent in self.ports.agents.list()? {
            if !is_autonomy_due(&agent, now_ms, self.started_at) {
                continue;
            }
            let Some(channel) = autonomy_channel(&agent, &channels) else {
                continue;
            };
            let outlook = self.outlook(&agent, channel)?;
            if !outlook.work {
                self.mark_run(agent, now_ms, None)?;
                continue;
            }
            let job = JobSpec::autonomous(agent.id.clone(), channel.id.clone());
            if self.conversation.enqueue_autonomous(job).await {
                self.mark_run(agent, now_ms, Some(outlook.mark))?;
                queued += 1;
            }
        }
        if queued > 0 {
            self.ports.events.state_changed();
        }
        Ok(queued)
    }

    /// 自発活動を今すぐ1回積む（待機中のジョブがあれば合流する）。変化がなくても動かす
    pub fn run_now(&self, agent_id: &AgentId) -> AppResult<()> {
        let agent =
            self.ports.agents.get(agent_id)?.filter(Agent::is_active).ok_or(AppError::NotFound(subject::agent()))?;
        let channels = self.ports.channels.list()?;
        let channel =
            autonomy_channel(&agent, &channels).ok_or_else(|| AppError::validation(not_in_any_channel(&agent.name)))?;
        let mark = match agent.autonomy_mode {
            AutonomyMode::Activity => self.latest_seq(&agent, channel)?,
            AutonomyMode::Consolidate => {
                let (count, newest) = self.ports.memory.stale_mark(&agent.id, &channel.id)?;
                if count < *MERGE_SOURCES.start() {
                    return Err(AppError::validation(nothing_to_consolidate(&agent.name)));
                }
                newest
            }
        };
        self.conversation.enqueue(vec![JobSpec::autonomous(agent.id.clone(), channel.id.clone())]);
        self.mark_run(agent, self.ports.clock.now_ms(), Some(mark))?;
        self.ports.events.state_changed();
        Ok(())
    }

    /// 動かす価値があるか。活動: 前回見たあとにチャンネルで何かあった（一度も動いていなければ必ず動かす）。
    /// 棚卸し: まとめるほど断片が溜まっていて、前回のあとに新しい断片が増えた
    fn outlook(&self, agent: &Agent, channel: &Channel) -> AppResult<Outlook> {
        match agent.autonomy_mode {
            AutonomyMode::Activity => {
                let latest = self.latest_seq(agent, channel)?;
                Ok(Outlook {
                    work: agent.last_autonomous_at.is_none() || latest > agent.autonomy_seen_seq,
                    mark: latest,
                })
            }
            AutonomyMode::Consolidate => {
                let (count, newest) = self.ports.memory.stale_mark(&agent.id, &channel.id)?;
                Ok(Outlook { work: count >= CONSOLIDATION_MIN && newest > agent.autonomy_seen_seq, mark: newest })
            }
        }
    }

    /// チャンネルで本人以外が最後に発言した seq（なければ 0）。自分の投稿は変化に数えない
    fn latest_seq(&self, agent: &Agent, channel: &Channel) -> AppResult<i64> {
        let recent = self.ports.messages.list(&channel.id, MessageFilter::All, None, RECENT_MESSAGES)?;
        let others = recent.iter().rev().find(|message| message.author_id.agent_id() != Some(&agent.id));
        Ok(others.map_or(0, |message| message.seq))
    }

    /// 前回の時刻を進める。mark があれば、見た位置も進める
    fn mark_run(&self, mut agent: Agent, now_ms: i64, mark: Option<i64>) -> AppResult<()> {
        agent.last_autonomous_at = Some(now_ms);
        if let Some(mark) = mark {
            agent.autonomy_seen_seq = mark;
        }
        self.ports.agents.update(&agent)
    }
}

/// 参加しているチャンネルがないので、自発活動を始められないときの文面
fn not_in_any_channel(name: &str) -> String {
    locale::pick([
        format!("{name} はどのチャンネルにも参加していません"),
        format!("{name} is not a member of any channel"),
        format!("{name} 未加入任何频道"),
        format!("{name} 未加入任何頻道"),
        format!("{name}은(는) 어떤 채널에도 참여하고 있지 않습니다"),
    ])
}

/// 記憶の棚卸しを頼まれたが、まとめられる記憶がないときの文面
fn nothing_to_consolidate(name: &str) -> String {
    locale::pick([
        format!("{name} には、まとめられる記憶がまだありません"),
        format!("{name} has no memories to consolidate yet"),
        format!("{name} 还没有可以整理的记忆"),
        format!("{name} 還沒有可以整理的記憶"),
        format!("{name}에게는 아직 정리할 기억이 없습니다"),
    ])
}
