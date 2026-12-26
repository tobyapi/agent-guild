//! エージェントのデータ（TS の Agent と AgentInput）。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::{PermissionKey, Permissions, Persona, UnmentionedPolicy};
use crate::autonomy::AutonomyMode;
use crate::backend::WINDOWS_BASH_OPTION;
use crate::ids::{AgentId, ChannelId};

/// 作成・更新で受け取る項目（TS の AgentInput）
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInput {
    pub name: String,
    pub avatar: String,
    pub color: String,
    /// アイコンの枠の ID（空は枠なし。古いデータにはないので既定は空）
    #[serde(default)]
    pub frame: String,
    pub tags: Vec<String>,
    pub role: String,
    pub personality: String,
    pub tone: String,
    #[serde(default)]
    pub voice: crate::voice::VoiceSettings,
    pub expertise: String,
    pub backend: String,
    pub model: String,
    pub backend_options: Map<String, Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub permissions: Option<Permissions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub explicit_permissions: Option<Vec<PermissionKey>>,
    pub unmentioned: UnmentionedPolicy,
    pub consultable: bool,
    pub can_delegate: bool,
    pub autonomy_enabled: bool,
    pub autonomy_interval_min: u32,
    pub autonomy_channel_id: Option<ChannelId>,
    /// 自発活動で何をするか（古い入力にはないので既定は activity）
    #[serde(default)]
    pub autonomy_mode: AutonomyMode,
    /// 4層ペルソナの追加設定（古い入力にはないので既定は空）
    #[serde(default)]
    pub persona: Persona,
}

/// エージェント（TS の Agent）
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Agent {
    pub id: AgentId,
    pub name: String,
    /// 絵文字、または data:image/... の画像
    pub avatar: String,
    pub color: String,
    /// アイコンの枠の ID（空は枠なし。`builtin:<名前>` か `custom:<ID>`。guild-domain の frame）
    #[serde(default)]
    pub frame: String,
    /// 先頭は作成したときの役割（行のないチャンネルでの既定）。残りは旧版の自由なタグで、保存だけして使わない
    pub tags: Vec<String>,
    pub role: String,
    pub personality: String,
    pub tone: String,
    #[serde(default)]
    pub voice: crate::voice::VoiceSettings,
    /// 得意分野（空でもよい）。相談相手の一覧やプロンプトに出る
    pub expertise: String,
    /// ランナーが申告したバックエンド ID（Rust では列挙しない）
    pub backend: String,
    /// 空文字ならバックエンドの既定モデル
    pub model: String,
    /// バックエンド固有の設定（キーと型は BackendInfo.options が定める）
    pub backend_options: Map<String, Value>,
    /// エージェントに保存した許可。実行時の利用可否はバックエンドによる
    pub permissions: Permissions,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub explicit_permissions: Vec<PermissionKey>,
    /// 旧版で設定済みのバックエンドと権限に対する互換実行。
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub legacy_permissions: bool,
    pub unmentioned: UnmentionedPolicy,
    /// 「相談のしかた」の相談相手の一覧に載る。全員がどのチャンネルのメンバーでもあるので、
    /// オフでもエージェントにメンションされれば答える（呼び出しは止まらない）
    pub consultable: bool,
    /// tasks ブロックでタスクを割り振れる（マネージャー。design.md §7.1）
    pub can_delegate: bool,
    pub autonomy_enabled: bool,
    pub autonomy_interval_min: u32,
    pub autonomy_channel_id: Option<ChannelId>,
    #[serde(default)]
    pub autonomy_mode: AutonomyMode,
    /// 前回の自発活動で見た位置（活動: チャンネルの最新の発言の seq、棚卸し: 候補の最新の ID）。
    /// アプリの中だけで使う記録なので、IPC には出さない
    #[serde(skip)]
    pub autonomy_seen_seq: i64,
    #[serde(default)]
    pub persona: Persona,
    pub last_autonomous_at: Option<i64>,
    pub created_at: i64,
    /// 論理削除。Some なら削除済み（過去の発言の表示にだけ使う）
    pub deleted_at: Option<i64>,
}

/// 隔離なし Bash の同意は「コマンドを実行」を許している間だけ持つ（オンに戻したら同意し直す）
fn consented_options(mut options: Map<String, Value>, permissions: Permissions) -> Map<String, Value> {
    if !permissions.run_commands {
        options.remove(WINDOWS_BASH_OPTION);
    }
    options
}

impl Agent {
    pub fn new(id: AgentId, input: AgentInput, created_at: i64) -> Self {
        // 分割代入にしておくと、AgentInput に項目を足したときにここがコンパイルエラーで知らせてくれる
        let AgentInput {
            name,
            avatar,
            color,
            frame,
            tags,
            role,
            personality,
            tone,
            voice,
            expertise,
            backend,
            model,
            backend_options,
            permissions,
            explicit_permissions,
            unmentioned,
            consultable,
            can_delegate,
            autonomy_enabled,
            autonomy_interval_min,
            autonomy_channel_id,
            autonomy_mode,
            persona,
        } = input;
        let permissions = permissions.unwrap_or_else(|| super::role_permissions(&tags));
        let mut explicit_permissions = explicit_permissions.unwrap_or_default();
        explicit_permissions.sort_unstable();
        explicit_permissions.dedup();
        Self {
            id,
            name,
            avatar,
            color,
            frame,
            tags,
            role,
            personality,
            tone,
            voice,
            expertise,
            backend,
            model,
            backend_options: consented_options(backend_options, permissions),
            permissions,
            explicit_permissions,
            legacy_permissions: false,
            unmentioned,
            consultable,
            can_delegate,
            autonomy_enabled,
            autonomy_interval_min,
            autonomy_channel_id,
            autonomy_mode,
            autonomy_seen_seq: 0,
            persona,
            last_autonomous_at: None,
            created_at,
            deleted_at: None,
        }
    }

    /// 編集できる項目を入力で置き換える（id・作成日時・最後の自発活動・削除状態は保つ）
    pub fn apply(&mut self, mut input: AgentInput) {
        input.permissions.get_or_insert(self.permissions);
        input.explicit_permissions.get_or_insert_with(|| self.explicit_permissions.clone());
        let next = Self::new(self.id.clone(), input, self.created_at);
        *self = Self {
            legacy_permissions: self.legacy_permissions
                && next.backend == self.backend
                && next.permissions == self.permissions
                && next.explicit_permissions.is_empty(),
            last_autonomous_at: self.last_autonomous_at,
            // 見た位置は活動と棚卸しで意味が違い、チャンネルごとの話でもあるので、どちらかを変えたら最初から
            autonomy_seen_seq: if next.autonomy_mode == self.autonomy_mode
                && next.autonomy_channel_id == self.autonomy_channel_id
            {
                self.autonomy_seen_seq
            } else {
                0
            },
            deleted_at: self.deleted_at,
            ..next
        };
    }

    /// 削除されていない
    pub fn is_active(&self) -> bool {
        self.deleted_at.is_none()
    }
}
