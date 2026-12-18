//! AIギルドのユースケース。外界とはポート（ports）越しにだけ話し、guild-domain だけに依存する。

pub mod agents;
pub mod autonomy;
pub mod backends;
pub mod background_generation;
pub mod backgrounds;
pub mod channels;
pub mod conversation;
pub mod error;
pub mod frames;
pub mod global_instructions;
pub mod guild;
pub mod language;
pub mod local_files;
pub mod maintenance;
pub mod memory;
pub mod notifications;
pub mod persona;
pub mod ports;
pub mod profile;
pub mod services;
pub mod skills;
pub mod snapshot;
pub mod storage;
pub mod text_export;
pub mod theme_generation;
pub mod worktree_home;

pub use error::{AppError, AppResult};
pub use services::{AppServices, Ports, StoragePorts};
