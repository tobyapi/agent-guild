//! CLI の更新の返し方（足した順に使う。なければ使用中とする）。

use std::collections::VecDeque;
use std::sync::Arc;

use guild_application::ports::RuntimeError;
use guild_domain::backend::CliUpdate;
use parking_lot::Mutex;
use tokio::sync::Notify;

#[derive(Default)]
pub struct CliUpdates {
    pub results: Mutex<VecDeque<Result<CliUpdate, RuntimeError>>>,
    /// 頼まれたバックエンド
    pub requests: Mutex<Vec<String>>,
    /// あれば、知らせるまで終わらない
    pub gate: Mutex<Option<Arc<Notify>>>,
}

impl CliUpdates {
    pub async fn run(&self, backend: &str) -> Result<CliUpdate, RuntimeError> {
        self.requests.lock().push(backend.to_owned());
        let gate = self.gate.lock().clone();
        if let Some(gate) = gate {
            gate.notified().await;
        }
        self.results.lock().pop_front().unwrap_or(Ok(CliUpdate::Busy))
    }
}
