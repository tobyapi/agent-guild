//! エージェント共通の権限・作業場所・メモと、旧版で保存した会話の境界、記憶の棚卸しの候補。
use crate::error::AppResult;
use crate::ports::WorkspacePaths;
use crate::services::Ports;
use guild_domain::agent::{effective_permissions, Agent, Permissions};
use guild_domain::autonomy::{AutonomyMode, CONSOLIDATION_BATCH};
use guild_domain::backend::BackendInfo;
use guild_domain::channel::Channel;
use guild_domain::conversation::{JobMode, JobSpec};
use guild_domain::memory::{MemoryCard, MERGE_SOURCES};

pub(super) struct RunScope {
    /// ランナーに渡すエージェントの権限（バックエンドやチャンネルでは変わらない）。
    /// 守れない操作を取り除くのはアダプタ（渡した権限を超えることはしない）
    pub permissions: Permissions,
    /// そのうち、このバックエンドが実際に使える操作（プロンプトの「できること」とスキルの準備に使う）
    pub usable: Permissions,
    pub paths: WorkspacePaths,
    pub memory: String,
}

pub(super) fn accepts_job(ports: &Ports, job: &JobSpec, channel: &Channel) -> AppResult<bool> {
    if channel.guard_old_roots {
        for root in job.conversations() {
            if ports.messages.get(root)?.is_some_and(|m| m.seq <= channel.history_after_seq) {
                return Ok(false);
            }
        }
    }
    Ok(true)
}

pub(super) fn prepare(ports: &Ports, agent: &Agent, backend: Option<&BackendInfo>) -> RunScope {
    let permissions = agent.behavior().permissions;
    let usable = effective_permissions(agent, backend);
    let paths = ports.workspace.run_paths(&agent.id, &agent.backend);
    let memory = if usable.can_read_memory() {
        ports.workspace.read_memory(&agent.id).unwrap_or_else(|error| {
            log::warn!("{} の MEMORY.md を読めませんでした: {error}", agent.name);
            String::new()
        })
    } else {
        String::new()
    };
    RunScope { permissions, usable, paths, memory }
}

/// 自発活動が「記憶の棚卸し」のエージェントに渡す、長く使っていない記憶。足りなければ空（ふつうの自発活動になる）
pub(super) fn consolidation(ports: &Ports, job: &JobSpec, agent: &Agent) -> Vec<MemoryCard> {
    if job.mode != JobMode::Autonomous || agent.autonomy_mode != AutonomyMode::Consolidate {
        return Vec::new();
    }
    match ports.memory.stale(&agent.id, &job.channel_id, CONSOLIDATION_BATCH) {
        Ok(cards) if cards.len() >= *MERGE_SOURCES.start() => cards,
        Ok(_) => Vec::new(),
        Err(error) => {
            log::warn!("{} の棚卸しの候補を読めませんでした: {error}", agent.name);
            Vec::new()
        }
    }
}
