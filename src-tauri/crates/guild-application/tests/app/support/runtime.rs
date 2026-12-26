//! 台本どおりに返すランタイム（agent-runner の代わり）。エージェントは作業場所のパスで見分ける。

use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};

use async_trait::async_trait;
use guild_application::ports::{
    AgentRuntime, ImageRuntimeRequest, RunUpdate, RuntimeError, RuntimeRequest, UpdateSink,
};
use guild_domain::backend::{BackendInfo, CliUpdate, InstallGuide, RuntimeState, RuntimeStatus, StartSpec};
use guild_domain::locale::Language;
use guild_domain::operation_approval::ApprovalDecision;
use parking_lot::Mutex;
use tokio::sync::Notify;

pub use super::backends::ready_backend;
use super::frames::ImageScript;

pub const THEME_CANDIDATE: &str = include_str!("../../../../../../contracts/ipc/theme-candidate.json");

mod script;
pub use script::{reply, Script};

#[derive(Default)]
pub struct FakeRuntime {
    pub theme_response: Mutex<Option<String>>,
    pub theme_requests: Mutex<Vec<(String, String, String)>>,
    pub backgrounds: super::backgrounds::BackgroundRenderer,
    scripts: Mutex<HashMap<String, VecDeque<Script>>>,
    /// (ジョブ ID, エージェント ID, 依頼)
    pub requests: Mutex<Vec<(String, String, RuntimeRequest)>>,
    pub decisions: Mutex<Vec<(String, String, ApprovalDecision)>>,
    pub cancelled: Mutex<Vec<String>>,
    pub backends: Mutex<Vec<BackendInfo>>,
    pub probes: AtomicUsize,
    /// login を頼まれたバックエンド（頼まれた順）
    pub logins: Mutex<Vec<String>>,
    pub cli_updates: super::cli_updates::CliUpdates,
    /// set_language で伝えられた言語（伝えられた順）
    pub languages: Mutex<Vec<Language>>,
    /// 画像の依頼の返し方（足した順に使う。なければ描けたことにする）と、届いた依頼
    pub image_scripts: Mutex<VecDeque<ImageScript>>,
    pub image_requests: Mutex<Vec<ImageRuntimeRequest>>,
    cancel_signal: Notify,
}

impl FakeRuntime {
    /// そのエージェントの次の実行の返し方を足す
    pub fn script(&self, agent_id: &str, script: Script) {
        self.scripts.lock().entry(agent_id.to_owned()).or_default().push_back(script);
    }

    /// そのエージェントへの依頼（実行順）
    pub fn requests_for(&self, agent_id: &str) -> Vec<RuntimeRequest> {
        let requests = self.requests.lock();
        requests.iter().filter(|(_, agent, _)| agent == agent_id).map(|(_, _, r)| r.clone()).collect()
    }

    async fn wait_cancel(&self, job_id: &str) -> Result<String, RuntimeError> {
        loop {
            let signal = self.cancel_signal.notified();
            if self.cancelled.lock().iter().any(|id| id == job_id) {
                return Err(RuntimeError::Cancelled);
            }
            signal.await;
        }
    }
}

/// 作業場所の末尾 <agent>/work からエージェント ID を取り出す
fn agent_of(workspace: &Path) -> String {
    let agent = workspace.parent().and_then(Path::file_name);
    agent.map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

#[async_trait]
impl AgentRuntime for FakeRuntime {
    async fn generate_theme(&self, id: &str, backend: &str, subject: &str) -> Result<String, RuntimeError> {
        self.theme_requests.lock().push((id.into(), backend.into(), subject.into()));
        if subject == "wait" {
            std::future::pending().await
        } else {
            Ok(self.theme_response.lock().take().unwrap_or_else(|| THEME_CANDIDATE.to_owned()))
        }
    }
    async fn generate_background(&self, id: &str, backend: &str, prompt: &str) -> Result<Vec<u8>, RuntimeError> {
        self.backgrounds.draw(id, backend, prompt).await
    }
    async fn cancel_background(&self, id: &str) {
        self.backgrounds.cancelled.lock().push(id.into());
    }

    fn status(&self) -> RuntimeStatus {
        RuntimeStatus { state: RuntimeState::Ready, message: String::new() }
    }

    fn backends(&self) -> Vec<BackendInfo> {
        self.backends.lock().clone()
    }

    async fn run(&self, job_id: &str, request: RuntimeRequest, on_update: UpdateSink) -> Result<String, RuntimeError> {
        let agent = agent_of(&request.workspace);
        on_update(RunUpdate::Activity("Web検索: テスト".to_owned()));
        let script = self.scripts.lock().get_mut(&agent).and_then(VecDeque::pop_front);
        self.requests.lock().push((job_id.to_owned(), agent, request));
        match script.unwrap_or_else(|| reply("[PASS]")) {
            Script::Reply(text) => Ok(text),
            Script::Fail(message) => Err(RuntimeError::Failed(message)),
            Script::Measured(events, result) => {
                for event in events {
                    on_update(RunUpdate::Usage(event));
                }
                result
            }
            Script::Hang => self.wait_cancel(job_id).await,
            Script::UpdatesThenCancel(events) => {
                events.into_iter().for_each(on_update);
                self.wait_cancel(job_id).await
            }
            Script::Gate(gate, text) => tokio::select! {
                () = gate.notified() => Ok(text),
                cancelled = self.wait_cancel(job_id) => cancelled,
            },
            Script::Stubborn(gate, text) => {
                gate.notified().await;
                Ok(text)
            }
            Script::Posts(posts, text) => {
                for post in posts {
                    on_update(RunUpdate::Post(post));
                }
                Ok(text)
            }
            Script::Updates(events, text) => {
                for event in events {
                    on_update(event);
                }
                Ok(text)
            }
            Script::PhasedUpdates(before, gate, after) => {
                for event in before {
                    on_update(event);
                }
                gate.notified().await;
                for event in after {
                    on_update(event);
                }
                Ok("late final".into())
            }
            Script::LatePost(gate, post) => {
                gate.notified().await;
                on_update(RunUpdate::SkillObservation(Some("late-read".into())));
                on_update(RunUpdate::Post(post));
                Ok("[PASS]".to_owned())
            }
        }
    }

    async fn generate_image(
        &self,
        job_id: &str,
        request: ImageRuntimeRequest,
        on_update: UpdateSink,
    ) -> Result<(), RuntimeError> {
        on_update(RunUpdate::Activity("描いています".to_owned()));
        self.image_requests.lock().push(request);
        let script = self.image_scripts.lock().pop_front();
        match script.unwrap_or(ImageScript::Drawn) {
            ImageScript::Drawn => Ok(()),
            ImageScript::Fail(message) => Err(RuntimeError::Failed(message)),
            ImageScript::Hang => self.wait_cancel(job_id).await.map(|_| ()),
        }
    }

    async fn respond_to_approval(
        &self,
        job_id: &str,
        request_id: &str,
        decision: ApprovalDecision,
    ) -> Result<bool, RuntimeError> {
        self.decisions.lock().push((job_id.into(), request_id.into(), decision));
        Ok(true)
    }

    async fn cancel(&self, job_id: &str) {
        self.cancelled.lock().push(job_id.to_owned());
        self.cancel_signal.notify_waiters();
    }

    async fn probe(&self) -> Result<(), RuntimeError> {
        self.probes.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }

    async fn install_cli(&self, _guide: &InstallGuide) -> Result<(), RuntimeError> {
        Ok(())
    }

    async fn start(&self, _label: &str, _spec: &StartSpec) -> Result<(), RuntimeError> {
        Ok(())
    }

    async fn update_cli(&self, backend: &str) -> Result<CliUpdate, RuntimeError> {
        self.cli_updates.run(backend).await
    }

    async fn login(&self, backend: &str) -> Result<(), RuntimeError> {
        self.logins.lock().push(backend.to_owned());
        Ok(())
    }

    async fn api_key(&self, _backend: &str, _action: &str, _key: Option<&str>) -> Result<String, RuntimeError> {
        Ok(String::new())
    }

    async fn set_language(&self, language: Language) {
        self.languages.lock().push(language);
    }
}
