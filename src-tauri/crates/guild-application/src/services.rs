//! サービスの束（interface が Tauri の State として持つ）とポートの束。

use std::sync::Arc;

use guild_domain::storage::StorageInfo;

use crate::agents::AgentService;
use crate::autonomy::AutonomyService;
use crate::backends::BackendService;
use crate::channels::ChannelService;
use crate::conversation::ConversationService;
use crate::frames::FrameService;
use crate::guild::GuildService;
use crate::maintenance::Maintenance;
use crate::memory::MemoryService;
use crate::persona::{ExpressionService, PersonaService};
use crate::ports::{
    AgentRepository, AgentRuntime, AppControl, AttachmentStore, ChannelRepository, Clock, DataExporter,
    DelegationRepository, EventPublisher, ExpressionRepository, ExpressionSheets, Folders, FrameImageStore,
    FrameRepository, GuildStateRepository, IdGenerator, MemoryRepository, MessageRepository, ProfileRepository,
    SettingsStore, SkillLibraryScanner, SkillRecordRepository, SkillRepository, Spawner, StatisticsRepository,
    Workspace,
};
use crate::profile::ProfileService;
use crate::skills::library::SkillLibraryService;
use crate::skills::SkillService;
use crate::snapshot::SnapshotService;
use crate::storage::{Copier, StorageService};

/// 通常時に使うポート
#[derive(Clone)]
pub struct Ports {
    pub global_instructions: crate::global_instructions::GlobalInstructionsService,
    pub worktree_home: crate::worktree_home::WorktreeHomeService,
    pub agents: Arc<dyn AgentRepository>,
    pub channels: Arc<dyn ChannelRepository>,
    pub messages: Arc<dyn MessageRepository>,
    /// 記憶の手帳と整理（返答に付いた記憶操作と想起は messages）
    pub memory: Arc<dyn MemoryRepository>,
    /// 発言に貼られた画像の中身
    pub attachments: Arc<dyn AttachmentStore>,
    pub delegations: Arc<dyn DelegationRepository>,
    pub statistics: Arc<dyn StatisticsRepository>,
    pub skill_records: Arc<dyn SkillRecordRepository>,
    pub skills: Arc<dyn SkillRepository>,
    /// スキルライブラリのフォルダ（読むだけ）
    pub library: Arc<dyn SkillLibraryScanner>,
    pub profile: Arc<dyn ProfileRepository>,
    /// 生成したアイコンの枠
    pub frames: Arc<dyn FrameRepository>,
    /// 生成した枠の絵（PNG）
    pub frame_images: Arc<dyn FrameImageStore>,
    /// 表情の差分と、表情シートの切り出し
    pub expressions: Arc<dyn ExpressionRepository>,
    pub expression_sheets: Arc<dyn ExpressionSheets>,
    pub guild_state: Arc<dyn GuildStateRepository>,
    pub runtime: Arc<dyn AgentRuntime>,
    pub events: Arc<dyn EventPublisher>,
    pub notifications: Arc<crate::notifications::NotificationService>,
    pub workspace: Arc<dyn Workspace>,
    pub clock: Arc<dyn Clock>,
    pub ids: Arc<dyn IdGenerator>,
    pub spawner: Arc<dyn Spawner>,
}

/// 保存先の変更に使うポート（復旧モードでも使う）
#[derive(Clone)]
pub struct StoragePorts {
    /// いまのデータフォルダ（起動中は変わらない）
    pub info: StorageInfo,
    pub folders: Arc<dyn Folders>,
    pub settings: Arc<dyn SettingsStore>,
    pub control: Arc<dyn AppControl>,
}

/// 通常時のサービス一式
#[derive(Clone)]
pub struct AppServices {
    pub global_instructions: crate::global_instructions::GlobalInstructionsService,
    pub worktree_home: crate::worktree_home::WorktreeHomeService,
    pub agents: AgentService,
    pub channels: ChannelService,
    pub skills: SkillService,
    pub library: SkillLibraryService,
    pub guild: GuildService,
    pub profile: ProfileService,
    pub frames: FrameService,
    pub background_generation: crate::background_generation::BackgroundGenerationService,
    pub theme_generation: crate::theme_generation::ThemeGenerationService,
    pub snapshot: SnapshotService,
    pub backends: BackendService,
    pub conversation: ConversationService,
    pub autonomy: AutonomyService,
    pub memory: MemoryService,
    pub persona: PersonaService,
    pub expressions: ExpressionService,
    pub storage: StorageService,
}

impl AppServices {
    /// 組み立てる（実行管理のアクターと、自発活動の基準になる起動時刻もここで決まる）
    pub fn new(ports: Ports, storage: StoragePorts, exporter: Arc<dyn DataExporter>) -> Self {
        let started_at = ports.clock.now_ms();
        let maintenance = Maintenance::default();
        let conversation = ConversationService::new(ports.clone(), maintenance.clone(), storage.settings.clone());
        let copier = Copier { exporter, conversation: conversation.clone(), maintenance: maintenance.clone() };
        Self {
            global_instructions: ports.global_instructions.clone(),
            worktree_home: ports.worktree_home.clone(),
            agents: AgentService::new(ports.clone(), conversation.clone()),
            channels: ChannelService::new(ports.clone(), conversation.clone()),
            skills: SkillService::new(ports.clone()),
            library: SkillLibraryService::new(ports.clone(), storage.settings.clone(), storage.folders.clone()),
            guild: GuildService::new(ports.clone()),
            profile: ProfileService::new(ports.clone()),
            frames: FrameService::new(ports.clone()),
            background_generation: crate::background_generation::BackgroundGenerationService::new(ports.clone()),
            theme_generation: crate::theme_generation::ThemeGenerationService::new(ports.clone()),
            snapshot: SnapshotService::new(ports.clone(), conversation.clone()),
            backends: BackendService::new(ports.runtime.clone(), storage.settings.clone()),
            memory: MemoryService::new(ports.clone()),
            persona: PersonaService::new(ports.clone()),
            expressions: ExpressionService::new(ports.clone()),
            autonomy: AutonomyService::new(ports, conversation.clone(), maintenance, started_at),
            storage: StorageService::new(storage, Some(copier)),
            conversation,
        }
    }
}
