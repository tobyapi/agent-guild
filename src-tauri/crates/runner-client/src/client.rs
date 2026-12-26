//! 公開 API の `RunnerClient`。状態は監視タスク（supervisor）と共有し、1回の実行の流れは run.rs に任せる。

use std::sync::Arc;

use tokio::sync::watch;

use crate::shared::Shared;
use crate::wire::Request;
use crate::{
    run, supervisor, BackendInfo, ImageRequest, QuotaReading, RunRequest, RunnerConfig, RunnerError, RunnerStatus,
    UpdateFn,
};

/// ランナーとの接続。`Send + Sync` で、`Arc` に包んで複数タスクから同時に使ってよい。
pub struct RunnerClient {
    shared: Arc<Shared>,
}

impl RunnerClient {
    pub async fn generate_theme(&self, id: &str, backend: &str, subject: &str) -> Result<String, RunnerError> {
        run::run(&self.shared, id, run::Work::Theme { backend, subject }, Box::new(|_| {})).await
    }
    pub async fn generate_background(
        &self,
        id: &str,
        request: crate::BackgroundRequest,
    ) -> Result<String, RunnerError> {
        run::run(&self.shared, id, run::Work::Background(&request), Box::new(|_| {})).await
    }

    pub async fn cancel_background(&self, id: &str) {
        self.shared.jobs.request_cancel(id);
        if let Some(connection) = self.shared.current() {
            let _ = connection.send(&Request::BackgroundCancel { id }).await;
        }
    }
    /// 失敗しない。tokio ランタイムの文脈で呼ぶこと（監視タスクを spawn し、起動・再起動はそのタスクが行う）。
    pub fn new(config: RunnerConfig) -> Self {
        Self::new_with_auth_modes(config, std::collections::BTreeMap::new())
    }

    pub fn new_with_auth_modes(config: RunnerConfig, auth_modes: std::collections::BTreeMap<String, String>) -> Self {
        let shared = Arc::new(Shared::new(config, auth_modes));
        tokio::spawn(supervisor::supervise(Arc::clone(&shared)));
        Self { shared }
    }

    pub fn status(&self) -> RunnerStatus {
        self.shared.status.borrow().clone()
    }

    pub fn watch_status(&self) -> watch::Receiver<RunnerStatus> {
        self.shared.status.subscribe()
    }

    /// `ready`（と `backends` イベント）で申告されたバックエンド一覧。ready でなければ空
    pub fn backends(&self) -> Vec<BackendInfo> {
        self.shared.backends.borrow().clone()
    }

    pub fn watch_backends(&self) -> watch::Receiver<Vec<BackendInfo>> {
        self.shared.backends.subscribe()
    }

    /// バックエンドごとの最新の利用枠（届いた順。まだなければ空）
    pub fn quotas(&self) -> Vec<QuotaReading> {
        self.shared.quotas.borrow().clone()
    }

    pub fn watch_quotas(&self) -> watch::Receiver<Vec<QuotaReading>> {
        self.shared.quotas.subscribe()
    }

    /// 利用枠を読み直してもらい、終わるまで待つ（値は `watch_quotas` に届く）。60秒を過ぎたら Unavailable
    pub async fn read_quotas(&self, id: &str) -> Result<(), RunnerError> {
        let read = run::run(&self.shared, id, run::Work::Quota, Box::new(|_| {}));
        tokio::time::timeout(std::time::Duration::from_secs(60), read)
            .await
            .map_err(|_| RunnerError::Unavailable("quota read timed out".to_owned()))?
            .map(|_| ())
    }

    /// 1回実行して最終テキストを返す。途中経過と途中の投稿は `on_update` に届く。起動中なら ready になるまで
    /// （最長 ready_timeout）待ち、使えなければ `Err(Unavailable)`。登録前に停止されたら送信せず `Err(Cancelled)`。
    /// 実行中は終端イベントか接続断を確認してから `Err(Cancelled)`。
    pub async fn run(&self, job_id: &str, request: RunRequest, on_update: UpdateFn) -> Result<String, RunnerError> {
        run::run(&self.shared, job_id, run::Work::Run(&request), on_update).await
    }

    /// 画像を1枚描いてもらう（枠の生成を申告したバックエンドだけ）。成功したら PNG は `request.output` にある。
    /// 途中経過は `on_update` に届く。cancel 後は終端イベントか cancel_grace の早いほうで戻る
    pub async fn generate_image(
        &self,
        job_id: &str,
        request: ImageRequest,
        on_update: UpdateFn,
    ) -> Result<(), RunnerError> {
        run::run(&self.shared, job_id, run::Work::Image(&request), on_update).await.map(|_| ())
    }

    /// バックエンドのログインを始め、利用者が終える（窓が閉じる）まで待つ。終わるとランナーが状態を確かめ直す
    /// （`watch_backends` に届く）。`cancel(job_id)` で打ち切れる
    pub async fn login(&self, job_id: &str, backend: &str) -> Result<(), RunnerError> {
        run::run(&self.shared, job_id, run::Work::Login(backend), Box::new(|_| {})).await.map(|_| ())
    }

    /// 利用者の環境の CLI を更新し、終わるまで待つ。返すのは結果の JSON（protocol-backend.ts の CliUpdateResult）。
    /// 時間切れはランナーが決める（ここでは待ち続ける。ランナーが落ちたら `Disconnected`）
    pub async fn update_cli(&self, id: &str, backend: &str) -> Result<String, RunnerError> {
        run::run(&self.shared, id, run::Work::UpdateCli(backend), Box::new(|_| {})).await
    }

    pub async fn api_key(
        &self,
        id: &str,
        backend: &str,
        action: &str,
        key: Option<&str>,
    ) -> Result<String, RunnerError> {
        run::run(&self.shared, id, run::Work::ApiKey { backend, action, key }, Box::new(|_| {})).await
    }

    pub async fn set_backend_auth_mode(&self, id: &str, backend: &str, mode: &str) -> Result<(), RunnerError> {
        self.shared.set_backend_auth_mode(backend, mode);
        self.wait_for_probe(id, run::Work::AuthMode { backend, mode }).await
    }

    /// 言語（"ja"・"en"・"zh-Hans"・"zh-Hant"・"ko"）を変える。以後の起動の環境変数とこのクレートの文面に使い、
    /// ready のランナーには setLanguage を送る（ready でなければ、次の起動の環境変数か ready のあとの送信で伝わる）
    pub async fn set_language(&self, language: &str) {
        self.shared.set_language(language);
        if let Some(connection) = self.shared.current() {
            let _ = connection.send(&Request::SetLanguage { language }).await;
        }
    }

    /// Forward the user's decision. The runner is authoritative about expiry and consumes the ID once.
    pub async fn respond_to_approval(
        &self,
        id: &str,
        request_id: &str,
        decision: crate::ApprovalDecision,
    ) -> Result<bool, RunnerError> {
        let Some(connection) = self.shared.current().filter(|_| self.shared.jobs.is_active(id)) else {
            return Ok(false);
        };
        connection.send(&Request::ApprovalResponse { id, request_id, decision }).await?;
        Ok(true)
    }

    /// ジョブの中断を要求する。会話の実行は登録前の要求も受け付ける。
    pub async fn cancel(&self, job_id: &str) {
        if !self.shared.jobs.request_cancel(job_id) {
            return;
        }
        if let Some(connection) = self.shared.current() {
            let _ = connection.send(&Request::Cancel { id: job_id }).await;
        }
    }

    /// バックエンドの状態を確認し直し、結果を待つ。送信失敗・切断・30秒の応答待ち超過はエラー。
    pub async fn probe(&self) -> Result<(), RunnerError> {
        static NEXT_PROBE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        let id = format!("runner-probe-{}", NEXT_PROBE.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
        self.wait_for_probe(&id, run::Work::Probe).await
    }

    async fn wait_for_probe(&self, id: &str, work: run::Work<'_>) -> Result<(), RunnerError> {
        let refresh = run::run(&self.shared, id, work, Box::new(|_| {}));
        tokio::time::timeout(std::time::Duration::from_secs(30), refresh)
            .await
            .map_err(|_| RunnerError::Unavailable(self.probe_timed_out()))?
            .map(|_| ())
    }

    fn probe_timed_out(&self) -> String {
        let texts = [
            "バックエンドの再確認がタイムアウトしました",
            "Timed out rechecking the backends",
            "重新检查后端超时",
            "重新檢查後端逾時",
            "백엔드를 다시 확인하다 시간이 초과되었습니다",
        ];
        self.shared.pick(texts).to_owned()
    }

    /// `shutdown` を送って子プロセスを終了させ（猶予を過ぎたら kill）、以後は再起動しない
    pub async fn shutdown(&self) {
        supervisor::shutdown(&self.shared).await;
    }
}

impl Drop for RunnerClient {
    /// shutdown せずに捨てられたら監視タスクを止める。共有状態が消えると接続が捨てられ、子プロセスは kill される
    fn drop(&mut self) {
        self.shared.closing.send_replace(true);
    }
}
