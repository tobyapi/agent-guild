//! 外界とのポート（トレイト）。実装は本体クレートの infrastructure、テストではインメモリのフェイク。

mod attachments;
mod expressions;
mod frame_images;
mod library;
mod memory;
mod repositories;
mod runtime;
mod storage;
mod system;

pub use attachments::AttachmentStore;
pub use expressions::{ExpressionRepository, ExpressionSheets};
pub use frame_images::{FrameImageStore, FrameImportError};
pub use library::{DirProblem, DirScan, FoundSkill, SkillFileError, SkillLibraryScanner};
pub use memory::{MemoryRepository, MemorySweep};
pub use repositories::{
    AgentRepository, ChannelRepository, DelegationRepository, FrameRepository, GuildStateRepository, InterruptedJob,
    MessageFilter, MessageRepository, ProfileRepository, SkillRecordRepository, SkillRepository, StatisticsRepository,
};
pub use runtime::{
    AgentRuntime, ImagePayload, ImageRuntimeRequest, RunUpdate, RuntimeError, RuntimeRequest, SkillFilePayload,
    SkillPayload, UpdateSink,
};
pub use storage::{DataExporter, FolderState, Folders, LaunchSettings, SettingsEdit, SettingsStore, TargetFolder};
pub use system::{
    AppControl, BoxTask, Clock, DesktopNotifier, EventPublisher, IdGenerator, Spawner, Workspace, WorkspacePaths,
};
