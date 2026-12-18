//! 表情の差分のユースケース: 見る・1つずつ差し替える・画像を描けるバックエンドに表情シートを描いてもらって切り出す。
//! 描くのは枠の生成と同じ画像の依頼（権限なし）。作業場所は tools/expressions/ を使う。

use std::sync::Arc;
use std::time::Duration;

use guild_domain::agent::{expression_prompt, validate_expression_image, Agent, AgentExpressions, ExpressionSlot};
use guild_domain::backend::{BackendInfo, BackendStatus};
use guild_domain::error::ValidationError;
use guild_domain::ids::AgentId;
use parking_lot::Mutex;

use super::texts;
use crate::error::{subject, AppError, AppResult};
use crate::ports::{ImageRuntimeRequest, RuntimeError};
use crate::services::Ports;

/// 表情シートが返るのを待つ上限
pub const EXPRESSION_GENERATION_TIMEOUT: Duration = Duration::from_secs(600);
const SCRATCH: &str = "expressions";
const OUTPUT_FILE: &str = "sheet.png";

#[derive(Clone)]
pub struct ExpressionService {
    ports: Ports,
    /// 生成中のジョブ ID（取り消しに使う）
    running: Arc<Mutex<Vec<String>>>,
}

impl ExpressionService {
    pub fn new(ports: Ports) -> Self {
        Self { ports, running: Arc::default() }
    }

    pub fn get(&self, agent: &AgentId) -> AppResult<AgentExpressions> {
        self.ports.expressions.list(agent)
    }

    /// image が None ならそのスロットを消す（通常の表情に戻る）
    pub fn set(&self, agent: &AgentId, slot: ExpressionSlot, image: Option<&str>) -> AppResult<AgentExpressions> {
        self.require(agent)?;
        if let Some(image) = image {
            validate_expression_image(image)?;
        }
        self.ports.expressions.set(agent, slot, image)?;
        self.ports.events.expressions_changed(agent);
        self.get(agent)
    }

    /// アバターを見本に、5つの表情を1枚のシートとして描いてもらい、切り出して入れ替える
    pub async fn generate(&self, agent: &AgentId, backend_id: &str) -> AppResult<AgentExpressions> {
        let agent = self.require(agent)?;
        let backend = self.drawing_backend(backend_id)?;
        let paths = self.ports.workspace.prepare_scratch(SCRATCH, &backend.id)?;
        let reference = self.ports.expression_sheets.stage(&agent.avatar, &paths.work)?;
        let output = paths.work.join(OUTPUT_FILE);
        let request = ImageRuntimeRequest {
            backend: backend.id.clone(),
            data_root: paths.data_root,
            workspace: paths.work,
            state_dir: paths.state,
            system_prompt: String::new(),
            prompt: expression_prompt(
                &agent.name,
                &agent.avatar,
                reference.as_ref().map(|path| path.display().to_string()).as_deref(),
                &output.display().to_string(),
            ),
            skills: Vec::new(),
            output: output.clone(),
        };
        self.draw(request).await?;
        let expressions = self.ports.expression_sheets.slice(&output)?;
        self.ports.expressions.replace(&agent.id, &expressions)?;
        self.ports.events.expressions_changed(&agent.id);
        Ok(expressions)
    }

    /// 生成中の表情をすべて取り消す（なければ何もしない）
    pub async fn cancel_generation(&self) {
        let jobs = self.running.lock().clone();
        for job in jobs {
            self.ports.runtime.cancel(&job).await;
        }
    }

    async fn draw(&self, request: ImageRuntimeRequest) -> AppResult<()> {
        let job_id = format!("expressions-{}", self.ports.ids.new_id());
        self.running.lock().push(job_id.clone());
        let run = self.ports.runtime.generate_image(&job_id, request, Box::new(|_| {}));
        let result = tokio::time::timeout(EXPRESSION_GENERATION_TIMEOUT, run).await;
        self.running.lock().retain(|id| id != &job_id);
        match result {
            Ok(Ok(())) => Ok(()),
            Ok(Err(RuntimeError::Cancelled)) => Err(AppError::Runtime(texts::cancelled().to_owned())),
            Ok(Err(RuntimeError::Failed(message))) => Err(AppError::Runtime(message)),
            Err(_) => {
                self.ports.runtime.cancel(&job_id).await;
                Err(AppError::Runtime(texts::timed_out().to_owned()))
            }
        }
    }

    /// 画像を描けると申告していて（frame_generation）、いま使えるバックエンドだけ
    fn drawing_backend(&self, backend_id: &str) -> AppResult<BackendInfo> {
        let backend_id = backend_id.trim();
        let backend = self.ports.runtime.backends().into_iter().find(|backend| backend.id == backend_id);
        let problem = match backend {
            Some(backend) if !backend.frame_generation => texts::cannot_draw(),
            Some(backend) if backend.status == BackendStatus::Ready => return Ok(backend),
            _ => texts::not_ready(),
        };
        Err(AppError::Validation(ValidationError::on("backendId", problem)))
    }

    fn require(&self, id: &AgentId) -> AppResult<Agent> {
        self.ports.agents.get(id)?.filter(Agent::is_active).ok_or(AppError::NotFound(subject::agent()))
    }
}
