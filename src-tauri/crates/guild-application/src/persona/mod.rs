//! 人格の確認のユースケース: 保存前の設定でのシステムプロンプトの占有量（容量ゲージ）と、実際のモデルに一言を
//! 言ってもらう「実声テスト」。どちらも保存せず、発言も作らない。

mod expressions;
mod texts;

pub use expressions::ExpressionService;

use std::time::Duration;

use guild_domain::agent::{effective_permissions, Agent, AgentInput, Permissions};
use guild_domain::backend::BackendStatus;
use guild_domain::error::ValidationError;
use guild_domain::ids::AgentId;
use guild_domain::locale;
use guild_domain::message::Message;
use guild_domain::prompt::{audition_prompt, audition_system_prompt, AuditionScene, PromptContext, PromptGauge};

use crate::error::{subject, AppError, AppResult};
use crate::ports::{RuntimeError, RuntimeRequest};
use crate::services::Ports;
use crate::skills::role;

/// 実声テストの返答を待つ上限
pub const VOICE_TEST_TIMEOUT: Duration = Duration::from_secs(120);
/// 作業場所の名前（tools/<この名前>/）
const SCRATCH: &str = "audition";

#[derive(Clone)]
pub struct PersonaService {
    ports: Ports,
}

impl PersonaService {
    pub fn new(ports: Ports) -> Self {
        Self { ports }
    }

    /// 編集中の設定（id は編集中のエージェント。新規なら None）で、ロビーでのシステムプロンプトを組み立てて量る
    pub fn gauge(&self, input: AgentInput, id: Option<&AgentId>) -> AppResult<PromptGauge> {
        let agent = self.draft(input, id);
        let backends = self.ports.runtime.backends();
        let backend = backends.iter().find(|backend| backend.id == agent.backend);
        let channels = self.ports.channels.list()?;
        let channel = channels
            .iter()
            .find(|channel| channel.is_lobby)
            .or(channels.first())
            .ok_or(AppError::NotFound(subject::channel()))?;
        // ロビーでの役割は、保存済みの行（サイドバーで変える。編集画面の保存では変わらない）で量る。
        // 行のない人（新規の下書き）は、作成のときに入る行（先頭タグの役割の既定）で量る
        let mut channel = channel.clone();
        if channel.role_of(&agent.id).is_none() {
            channel.roles.push(agent.new_channel_role());
        }
        let channel = &channel;
        let mut agents = self.ports.agents.list()?;
        agents.retain(|other| other.id != agent.id);
        agents.push(agent.clone());
        // 会話の実行と同じ関数で数える（ロビーの役割で足すスキルも入る。新規の下書きに本人のスキルはまだない）
        let permissions = effective_permissions(&agent, backend);
        let skills = role::runnable_in(&self.ports, &agent, channel, &permissions)?;
        let memory = id.and_then(|id| self.ports.workspace.read_memory(id).ok()).unwrap_or_default();
        let me = self.ports.profile.get()?;
        let now_label = self.ports.clock.local_label(self.ports.clock.now_ms());
        let worktree_home = self.ports.worktree_home.effective();
        let time_label = |ms: i64| self.ports.clock.local_label(ms);
        let attachment_path = |_: &Message, _: &guild_domain::attachment::Attachment| String::new();
        let ctx = PromptContext {
            agent: &agent,
            permissions,
            channel,
            agents: &agents,
            backends: &backends,
            me: &me,
            skills: &skills,
            memory: &memory,
            now_label: &now_label,
            time_label: &time_label,
            attachment_path: &attachment_path,
            delegation: None,
            language: locale::current(),
            worktree_home: &worktree_home,
            consolidation: &[],
        };
        Ok(self.ports.global_instructions.gauge(&ctx))
    }

    /// 編集中の人格で、場面に合う一言を実際のモデルに言ってもらう（権限なし・保存なし）
    pub async fn voice_test(&self, input: AgentInput, scene: AuditionScene) -> AppResult<String> {
        let agent = self.draft(input, None);
        let ready =
            self.ports.runtime.backends().iter().any(|b| b.id == agent.backend && b.status == BackendStatus::Ready);
        if !ready {
            return Err(AppError::Validation(ValidationError::on("backend", texts::not_ready())));
        }
        let paths = self.ports.workspace.prepare_scratch(SCRATCH, &agent.backend)?;
        let language = locale::current();
        let me = self.ports.profile.get()?;
        let request = RuntimeRequest {
            timeout_minutes: None,
            backend: agent.backend.clone(),
            data_root: paths.data_root,
            workspace: paths.work,
            state_dir: paths.state,
            readable_dirs: Vec::new(),
            system_prompt: audition_system_prompt(
                &agent,
                language,
                self.ports.global_instructions.usable_expressiveness(),
            ),
            prompt: audition_prompt(scene, &me.name, language),
            intent: texts::audition_intent().to_owned(),
            model: agent.model.clone(),
            permissions: Permissions::default(),
            explicit_permissions: Vec::new(),
            legacy_permissions: false,
            skills: Vec::new(),
            images: Vec::new(),
            options: agent.backend_options.clone(),
        };
        let job_id = format!("audition-{}", self.ports.ids.new_id());
        let run = self.ports.runtime.run(&job_id, request, Box::new(|_| {}));
        match tokio::time::timeout(VOICE_TEST_TIMEOUT, run).await {
            Ok(Ok(text)) if !text.trim().is_empty() => Ok(text.trim().to_owned()),
            Ok(Ok(_)) => Err(AppError::Runtime(texts::empty_voice().to_owned())),
            Ok(Err(RuntimeError::Cancelled)) => Err(AppError::Runtime(texts::cancelled().to_owned())),
            Ok(Err(RuntimeError::Failed(message))) => Err(AppError::Runtime(message)),
            Err(_) => {
                self.ports.runtime.cancel(&job_id).await;
                Err(AppError::Runtime(texts::timed_out().to_owned()))
            }
        }
    }

    /// 検証前の入力のまま（編集の途中でも量れるように）エージェントの形にする。人格だけは範囲に収める
    fn draft(&self, mut input: AgentInput, id: Option<&AgentId>) -> Agent {
        if input.persona.normalize().is_err() {
            input.persona.instructions =
                input.persona.instructions.trim().chars().take(guild_domain::agent::INSTRUCTIONS_MAX_CHARS).collect();
        }
        let saved = id.and_then(|id| self.ports.agents.get(id).ok().flatten());
        input.permissions = input.permissions.or(saved.as_ref().map(|agent| agent.permissions));
        if let Some(saved) = &saved {
            input.tags.clone_from(&saved.tags); // 保存と同じく、届いたタグは使わない
        }
        let id = id.cloned().unwrap_or_else(|| AgentId::new("draft"));
        Agent::new(id, input, self.ports.clock.now_ms())
    }
}
