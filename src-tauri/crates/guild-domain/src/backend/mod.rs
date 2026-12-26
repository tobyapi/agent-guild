//! ランナーが申告するバックエンド（Claude / Codex / 将来の追加分）とランナー自体の状態。Rust では列挙しない。

mod options;
mod quota;
mod setup;
mod update;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::agent::{PermissionKey, Permissions};

pub use options::sanitize_backend_options;
pub use quota::{QuotaPeriod, QuotaReading, QuotaScope, QuotaState, QuotaTokens, QuotaWindow};
pub use setup::{ApiKeySpec, BackendSetup, InstallGuide, LoginSpec, ManualCli, StartSpec, UpdateSpec};
pub use update::{CliUpdate, CliUpdateReport, CliUpdateStatus};

/// backendOptions の推論の深さのキー（値は、選んだモデルの ModelSpec.efforts のどれか）
pub const EFFORT_OPTION: &str = "effort";

/// backendOptions の利用枠のキー（値は、選んだモデルの ModelSpec.access_programs のどれか。なければ既定の枠）
pub const ACCESS_PROGRAM_OPTION: &str = "accessProgram";

/// ネイティブ Windows の Claude で隔離なしの Bash を許可する、エージェントごとの追加設定。
pub const WINDOWS_BASH_OPTION: &str = "windowsUnsandboxedBash";

/// バックエンドの状態（認証の有無など）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackendStatus {
    Ready,
    NeedsAuth,
    Stopped,
    Unavailable,
}

/// バックエンド固有設定の値の型
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OptionType {
    String,
    Number,
    Boolean,
    Select,
}

/// バックエンド固有設定の項目定義（TS の OptionSpec）
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OptionSpec {
    pub key: String,
    pub label: String,
    pub description: String,
    #[serde(rename = "type")]
    pub value_type: OptionType,
    /// value_type が select のときの選択肢
    pub choices: Vec<String>,
    /// string | number | boolean | null
    pub default: Value,
}

/// 「when の権限を許すなら、requires の権限もすべて必要」という規則（TS の PermissionRule）。
/// アダプタが守れない権限の組み合わせを申告し、Rust の保存時検証と React の編集画面で使う
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionRule {
    pub when: PermissionKey,
    pub requires: Vec<PermissionKey>,
}

impl PermissionRule {
    /// 実効権限がこの規則に反していれば、足りない権限
    pub fn missing(&self, effective: &Permissions) -> Vec<PermissionKey> {
        if !effective.get(self.when) {
            return Vec::new();
        }
        self.requires.iter().copied().filter(|key| !effective.get(*key)).collect()
    }
}

/// 作業の途中でチャットに投稿する方法（TS の MidRunPost）。プロンプトの案内を変える
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MidRunPost {
    /// 投稿用のツール（post）を呼ぶ
    Tool,
    /// ツールを使う前に書いた文章が、そのまま投稿される
    Text,
}

/// 選べるモデル（TS の ModelSpec。id は実行時に渡す値）。efforts は選べる推論の深さ（浅い順。空なら選べない）、
/// default_effort は深さを選ばないときの深さ（None はバックエンドに任せる）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelSpec {
    pub id: String,
    pub label: String,
    pub description: String,
    pub efforts: Vec<String>,
    pub default_effort: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    /// アプリ側の道具対応（OllamaのnativeまたはJSON操作）。
    pub tools: Option<bool>,
    /// 選べる利用枠（Codex の Cyber のアクセスプログラム。例: standard・daybreak_blue）。None なら枠を選べない
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_programs: Option<Vec<String>>,
}

/// TS の BackendInfo
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendInfo {
    pub id: String,
    pub label: String,
    /// 選べるモデル（分からなければ空）
    pub models: Vec<ModelSpec>,
    /// モデルを選ばないときに使うモデル（空ならバックエンドに任せる）
    pub default_model: String,
    /// バックエンドがそもそも提供できる能力
    pub capabilities: Permissions,
    pub status: BackendStatus,
    /// status が ready 以外のときの案内
    pub status_message: String,
    pub options: Vec<OptionSpec>,
    /// 守れない権限の組み合わせを防ぐ規則
    pub permission_rules: Vec<PermissionRule>,
    /// 旧版との互換実行を除いた場合に適用する追加の依存関係。
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub strict_permission_rules: Vec<PermissionRule>,
    /// どれかの組をすべて許すと、PC のどのファイルでも読めて外へも送れる権限の組（React が編集画面で知らせる。保存は止めない）
    pub leak_risks: Vec<Vec<PermissionKey>>,
    /// 役割で許可していなくても、このバックエンドでは止められない操作（React が編集画面で知らせる。権限そのものは役割で決まる）
    pub unrestricted: Vec<PermissionKey>,
    /// オフの制限を守れず、バックエンドが実行を拒む操作。
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub required_permissions: Vec<PermissionKey>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub legacy_read_with_outside_write: bool,
    /// 作業の途中でチャットに投稿する方法（途中では投稿できないなら None）
    pub mid_run_post: Option<MidRunPost>,
    /// 道具を使うかどうかを切り替える設定（options の真偽値の項目の key）。None なら役割の権限どおりに使う
    pub tools_option: Option<String>,
    /// この PC の中で動く（API の利用料がかからない）
    pub local: bool,
    /// このバックエンドでアイコンの枠を生成できる（申告のない古い形は false として読む）
    #[serde(default)]
    pub frame_generation: bool,
    #[serde(default)]
    pub background_generation: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub theme_generation: bool,
    /// アプリからのセットアップでできること
    pub setup: BackendSetup,
}

impl BackendInfo {
    pub fn is_ready(&self) -> bool {
        self.status == BackendStatus::Ready
    }

    /// 道具を使う設定（tools_option）を、利用者が有効にしているか（切り替えのないバックエンドでは false）
    pub fn tools_requested(&self, options: &serde_json::Map<String, Value>) -> bool {
        self.tools_option.as_ref().is_some_and(|key| options.get(key).and_then(Value::as_bool) == Some(true))
    }

    /// このエージェントの設定で道具を使えるか。切り替えのないバックエンドは常に使える。切り替えがあるバックエンドは、
    /// 有効にしていて、選んだモデルが道具に対応しているときだけ
    pub fn tools_enabled(&self, options: &serde_json::Map<String, Value>, model: &str) -> bool {
        self.tools_option.is_none()
            || (self.tools_requested(options) && self.model_spec(model).and_then(|spec| spec.tools) == Some(true))
    }

    /// 実際に使うモデル（空なら既定のモデル）の定義。モデルの一覧に無ければ None
    pub fn model_spec(&self, model: &str) -> Option<&ModelSpec> {
        let id = if model.is_empty() { self.default_model.as_str() } else { model };
        self.models.iter().find(|spec| spec.id == id)
    }
}

/// ランナー自体の状態
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RuntimeState {
    Starting,
    Ready,
    Unavailable,
}

/// TS の RuntimeStatus
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuntimeStatus {
    pub state: RuntimeState,
    pub message: String,
}

impl RuntimeStatus {
    pub fn starting() -> Self {
        Self { state: RuntimeState::Starting, message: String::new() }
    }
}
