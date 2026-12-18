//! 記憶の手帳のユースケース: 人間がエージェントの記憶（刻印・エピソード・氷室）とチャンネルの黒板を見て直す。
//! 忘却の沈降（0トークン）もここ。変えたら、全体用の記憶の書き出し（MEMORY.generated.md）を作り直して画面に知らせる。

mod texts;

use std::sync::Arc;

use guild_domain::agent::Agent;
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::memory::{
    CardPatch, Kind, MemoryCard, MemoryLedger, NewCard, Problem, BOARD_CHARS, CORE_CHARS, EPISODE_CHARS,
};
use guild_domain::prompt::MEMORY_TAIL_CHARS;
use parking_lot::Mutex;

use crate::error::{subject, AppError, AppResult};
use crate::services::Ports;

/// 沈降を確かめる間隔
const SWEEP_INTERVAL_MS: i64 = 60 * 60 * 1000;
/// 「この話題を忘れる」の語の最短の長さ（1字では広く消えすぎる）
const TOPIC_MIN_CHARS: usize = 2;

#[derive(Clone)]
pub struct MemoryService {
    ports: Ports,
    /// 次に沈降を確かめる時刻
    next_sweep: Arc<Mutex<i64>>,
}

impl MemoryService {
    pub fn new(ports: Ports) -> Self {
        Self { ports, next_sweep: Arc::default() }
    }

    /// エージェント1人の記憶と、プロンプトに入る量の目安
    pub fn ledger(&self, agent: &AgentId) -> AppResult<MemoryLedger> {
        self.agent(agent)?;
        Ok(MemoryLedger {
            cards: self.ports.memory.list(agent)?,
            core_limit: CORE_CHARS,
            episode_limit: EPISODE_CHARS,
            board_limit: BOARD_CHARS,
            memory_file_chars: self.ports.workspace.read_memory(agent).unwrap_or_default().trim().chars().count(),
            memory_file_limit: MEMORY_TAIL_CHARS,
        })
    }

    pub fn board(&self, channel: &ChannelId) -> AppResult<Vec<MemoryCard>> {
        self.channel(channel)?;
        self.ports.memory.board(channel)
    }

    pub fn add(&self, mut card: NewCard) -> AppResult<MemoryCard> {
        card.body = card.body.trim().to_owned();
        if card.kind == Kind::Board {
            // 黒板に人間が書いたものは、持ち主を付けない
            card.agent_id = None;
        }
        if let Some(agent) = &card.agent_id {
            self.agent(agent)?;
        }
        if let Some(channel) = &card.channel_id {
            self.channel(channel)?;
        }
        let saved = accepted(self.ports.memory.insert(&card, self.ports.clock.now_ms())?)?;
        self.changed(&[&saved]);
        Ok(saved)
    }

    pub fn update(&self, id: i64, mut patch: CardPatch) -> AppResult<MemoryCard> {
        let before = self.ports.memory.get(id)?.ok_or(AppError::NotFound(subject::memory()))?;
        patch.body = patch.body.map(|body| body.trim().to_owned());
        let saved = accepted(self.ports.memory.update(id, &patch, self.ports.clock.now_ms())?)?;
        self.changed(&[&before, &saved]);
        Ok(saved)
    }

    pub fn delete(&self, id: i64) -> AppResult<()> {
        let removed = self.ports.memory.delete(id)?.ok_or(AppError::NotFound(subject::memory()))?;
        self.changed(&[&removed]);
        Ok(())
    }

    /// topic を含む記憶をまとめて忘れ、消した件数を返す
    pub fn forget_topic(&self, agent: &AgentId, topic: &str) -> AppResult<usize> {
        self.agent(agent)?;
        let topic = topic.trim();
        if topic.chars().count() < TOPIC_MIN_CHARS {
            return Err(AppError::validation(texts::topic_too_short()));
        }
        let removed = self.ports.memory.forget_topic(agent, topic)?;
        if removed > 0 {
            self.export(agent);
            self.ports.events.memory_changed(Some(agent), None);
        }
        Ok(removed)
    }

    /// 前回から時間が経っていれば、忘却の沈降を1回行う（スケジューラが呼ぶ）
    pub fn sweep_if_due(&self, now_ms: i64) -> AppResult<()> {
        {
            let mut next = self.next_sweep.lock();
            if now_ms < *next {
                return Ok(());
            }
            *next = now_ms + SWEEP_INTERVAL_MS;
        }
        let sweep = self.ports.memory.sweep(now_ms)?;
        if sweep.changed() {
            log::info!("記憶を整理しました（氷室へ {} 件、消去 {} 件）", sweep.sunk, sweep.expired);
            for owner in &sweep.owners {
                self.export(owner);
            }
            self.ports.events.memory_changed(None, None);
        }
        Ok(())
    }

    /// 変わった記憶の持ち主の書き出しを作り直し、画面に知らせる
    fn changed(&self, cards: &[&MemoryCard]) {
        let mut owners: Vec<&AgentId> = cards.iter().filter_map(|card| card.agent_id.as_ref()).collect();
        owners.dedup();
        for owner in owners {
            self.export(owner);
        }
        let Some(card) = cards.last() else {
            return;
        };
        match card.kind {
            Kind::Board => self.ports.events.memory_changed(None, card.channel_id.as_ref()),
            Kind::Core | Kind::Episode => self.ports.events.memory_changed(card.agent_id.as_ref(), None),
        }
    }

    /// 全体用の記憶を人間向けのファイルへ書き出す。失敗しても記憶は保存済みなので、記録だけ残す
    fn export(&self, agent: &AgentId) {
        let written = self
            .ports
            .messages
            .generated_memory(agent)
            .and_then(|body| self.ports.workspace.write_generated_memory(agent, &body));
        if let Err(error) = written {
            log::warn!("MEMORY.generated.md を更新できませんでした: {error}");
        }
    }

    fn agent(&self, id: &AgentId) -> AppResult<Agent> {
        self.ports.agents.get(id)?.filter(Agent::is_active).ok_or(AppError::NotFound(subject::agent()))
    }

    fn channel(&self, id: &ChannelId) -> AppResult<()> {
        self.ports.channels.get(id)?.map(|_| ()).ok_or(AppError::NotFound(subject::channel()))
    }
}

/// 規則に合わなかった変更を、入力の問題として返す
fn accepted(result: Result<MemoryCard, Problem>) -> AppResult<MemoryCard> {
    result.map_err(|problem| match problem {
        Problem::Missing => AppError::NotFound(subject::memory()),
        Problem::Full => AppError::validation(texts::core_full()),
        Problem::Storage => AppError::validation(texts::not_saved()),
        Problem::Format | Problem::WithPass | Problem::Denied | Problem::Export => {
            AppError::validation(texts::invalid())
        }
    })
}
