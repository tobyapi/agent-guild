//! イベント・作業場所・再起動・時計・ID・タスク生成のポート。

use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;

use guild_domain::activity::ActivityState;
use guild_domain::delegation::Delegation;
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::message::Message;

use crate::error::AppResult;

/// React へのイベント（名前とペイロードは design.md §4）
pub trait EventPublisher: Send + Sync {
    fn message_created(&self, message: &Message);
    fn activity_changed(&self, state: &ActivityState);
    fn state_changed(&self);
    fn skills_changed(&self, agent: &AgentId);
    fn skill_library_changed(&self);
    fn operation_approval_changed(&self, _approval: &guild_domain::operation_approval::OperationApproval) {}
    /// 割り振りが作られた・サブタスクや全体の状態が変わった（全体の最新の値）
    fn delegation_changed(&self, delegation: &Delegation);
    /// 記憶が変わった（agent はその持ち主、channel は黒板が変わったチャンネル。どちらも None は全体の整理）
    fn memory_changed(&self, _agent: Option<&AgentId>, _channel: Option<&ChannelId>) {}
    /// 発言への相槌が変わった（その発言の最新の値）
    fn message_updated(&self, _message: &Message) {}
    /// そのエージェントの表情の差分が変わった
    fn expressions_changed(&self, _agent: &AgentId) {}
}

/// エージェントの作業場所（agents/<id>/work、全チャンネル共通）とアダプタの管理領域
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspacePaths {
    /// canonicalize 済みのデータフォルダ。ランナーが work/state の実体をこの中に束縛する。
    pub data_root: PathBuf,
    pub work: PathBuf,
    pub state: PathBuf,
}

pub trait Workspace: Send + Sync {
    /// エージェント共通の作業場所と管理領域のパス。ファイルはランナーがジョブを受理してから準備する
    fn run_paths(&self, agent: &AgentId, backend: &str) -> WorkspacePaths;
    /// エージェントに属さない一度きりの実行（アイコンの枠の生成など）の作業場所: tools/<purpose>/work と
    /// state/<backend>/ を、実行の前に用意する（state は作り直す）
    fn prepare_scratch(&self, purpose: &str, backend: &str) -> AppResult<WorkspacePaths>;
    /// work/ の場所（作らない。相談相手に読ませるときに使う）
    fn work_dir(&self, agent: &AgentId) -> PathBuf;
    /// work/MEMORY.md の内容（なければ空）
    fn read_memory(&self, agent: &AgentId) -> AppResult<String>;
    /// 全体用の DB 記憶を人間向けに書き出す。読み戻さない。
    fn write_generated_memory(&self, agent: &AgentId, body: &str) -> AppResult<()>;
    /// agents/<id>/ を消す（使用中なら再試行する）
    fn remove(&self, agent: &AgentId) -> AppResult<()>;
    /// OS のファイラで work/ を開く
    fn reveal(&self, agent: &AgentId) -> AppResult<()>;
}

/// OSへの提出が成功しても、画面に表示されたかは確認できない。
pub trait DesktopNotifier: Send + Sync {
    fn submit(&self, title: &str, body: &str) -> AppResult<()>;
}

pub trait AppControl: Send + Sync {
    /// アプリを再起動する（呼び出しから戻ったあとで終了処理が進む）
    fn restart(&self);
}

pub trait Clock: Send + Sync {
    /// UNIX ミリ秒（プロセス内で単調増加）
    fn now_ms(&self) -> i64;
    /// ローカル時刻の表示（例: "2026年11月8日(日) 15:30"）
    fn local_label(&self, ms: i64) -> String;
}

pub trait IdGenerator: Send + Sync {
    fn new_id(&self) -> String;
}

/// 生成するタスク
pub type BoxTask = Pin<Box<dyn Future<Output = ()> + Send + 'static>>;

/// タスクの生成（実装は tauri::async_runtime。テストでは tokio::spawn）
pub trait Spawner: Send + Sync {
    fn spawn(&self, task: BoxTask);
}
