//! Tauri コマンド（design.md §3）。すべて async で、引数 → サービス → 失敗は CommandError { code, message, field }。
//! JS の引数は camelCase、Rust の引数は snake_case（Tauri 2 が自動変換）。

pub mod agents;
mod approvals;
pub mod backgrounds;
pub mod boot;
pub mod channels;
pub mod frames;
pub mod global_instructions;
pub mod guild;
pub mod language;
pub mod links;
pub mod local_files;
mod memory;
pub mod messages;
pub mod notifications;
mod persona;
pub mod private_search;
pub mod profile;
pub mod run_limits;
pub mod skills;
pub mod snapshot;
pub mod storage;
pub mod themes;
pub mod update;
pub mod worktree_home;

use guild_application::AppError;
use guild_domain::error::CommandError;

/// コマンドの戻り値
pub type CommandResult<T> = Result<T, CommandError>;

/// ユースケースの失敗をコマンドの失敗にする（ログにも残す）
pub(crate) fn reject(error: AppError) -> CommandError {
    log::warn!("コマンドが失敗しました: {error}");
    error.to_command_error()
}

pub(crate) mod registry;
