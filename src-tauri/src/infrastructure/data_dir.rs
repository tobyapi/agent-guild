//! データフォルダの構成（design.md §11）: guild-data.json（ギルドのデータである印）と .lock（多重起動防止）。
//!   <dataDir>/guild-data.json  { "app": "agent-guild", "layoutVersion": 1 }
//!   <dataDir>/guild.db・.lock・agents/<agentId>/{work,state}/・attachments/<channelId>/（発言に貼った画像）

use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{self, Write};
use std::path::Path;
use std::thread;
use std::time::{Duration, Instant};

use guild_domain::locale;
use serde::{Deserialize, Serialize};

mod layout;
pub use layout::{check_managed_layout, managed_layout_message, ManagedLayoutError};

pub const MARKER_FILE: &str = "guild-data.json";
pub const DB_FILE: &str = "guild.db";
pub const LOCK_FILE: &str = ".lock";
pub const AGENTS_DIR: &str = "agents";
pub const ATTACHMENTS_DIR: &str = "attachments";
pub const BACKGROUNDS_DIR: &str = "backgrounds";
/// 生成したアイコンの枠の絵（PNG）
pub const FRAMES_DIR: &str = "frames";
const APP: &str = "agent-guild";
pub const LAYOUT_VERSION: u32 = 1;

/// ID などをフォルダ名・ファイル名の1要素として使える形にする（英数字・ハイフン・アンダースコア以外は "_"）。
/// 区切りや ".."、Windows のドライブ名・予約文字が残らないので、結合しても親フォルダの外を指さない
pub fn safe_component(name: &str) -> String {
    let safe: String =
        name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    if safe.is_empty() {
        "_".to_owned()
    } else {
        safe
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Marker {
    app: String,
    layout_version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    persona_presets_refreshed: Option<bool>,
    #[serde(flatten)]
    extra: serde_json::Map<String, serde_json::Value>,
}

/// 印の状態
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MarkerState {
    /// この版で使える
    Valid { persona_presets_refreshed: bool },
    /// 印がない
    Missing,
    /// 他のアプリの印
    Foreign,
    /// 新しい版の構成
    Newer(u32),
    /// 読めない（日本語の理由）
    Unreadable(String),
}

/// 印を読む
pub fn read_marker(dir: &Path) -> MarkerState {
    let text = match fs::read_to_string(dir.join(MARKER_FILE)) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return MarkerState::Missing,
        Err(error) => return MarkerState::Unreadable(error.to_string()),
    };
    match serde_json::from_str::<Marker>(&text) {
        Ok(marker) if marker.app != APP => MarkerState::Foreign,
        Ok(marker) if marker.layout_version > LAYOUT_VERSION => MarkerState::Newer(marker.layout_version),
        Ok(marker) => {
            MarkerState::Valid { persona_presets_refreshed: marker.persona_presets_refreshed.unwrap_or(false) }
        }
        Err(error) => MarkerState::Unreadable(locale::pick([
            format!("{MARKER_FILE} を読めません: {error}"),
            format!("Cannot read {MARKER_FILE}: {error}"),
            format!("无法读取 {MARKER_FILE}：{error}"),
            format!("無法讀取 {MARKER_FILE}：{error}"),
            format!("{MARKER_FILE}을(를) 읽을 수 없습니다: {error}"),
        ])),
    }
}

pub fn write_marker(dir: &Path) -> io::Result<()> {
    let marker = Marker {
        app: APP.to_owned(),
        layout_version: LAYOUT_VERSION,
        persona_presets_refreshed: None,
        extra: Default::default(),
    };
    let text = serde_json::to_string_pretty(&marker).map_err(io::Error::other)?;
    fs::write(dir.join(MARKER_FILE), text)
}

/// Publish the completion flag after the database update is durable.
pub fn mark_persona_presets_refreshed(dir: &Path) -> io::Result<()> {
    let path = dir.join(MARKER_FILE);
    let mut marker: Marker = serde_json::from_reader(File::open(&path)?).map_err(io::Error::other)?;
    marker.persona_presets_refreshed = Some(true);
    let updated = serde_json::to_vec_pretty(&marker).map_err(io::Error::other)?;
    let staged = dir.join(format!(".{MARKER_FILE}-{}.tmp", uuid::Uuid::new_v4()));
    let mut file = File::create_new(&staged)?;
    let write = file.write_all(&updated).and_then(|()| file.sync_all());
    drop(file);
    let result = write.and_then(|()| fs::rename(&staged, path));
    if result.is_err() {
        let _ = fs::remove_file(staged);
    }
    result
}

/// .lock 以外に何もない（または存在しない）フォルダか
pub fn is_empty_folder(dir: &Path) -> io::Result<bool> {
    match fs::read_dir(dir) {
        Ok(entries) => {
            for entry in entries {
                if entry?.file_name() != LOCK_FILE {
                    return Ok(false);
                }
            }
            Ok(true)
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(error) => Err(error),
    }
}

/// データフォルダの排他ロック。持っている間（プロセスが生きている間）だけ有効
pub struct DataDirLock {
    _file: File,
}

#[derive(Debug)]
pub enum LockError {
    /// 他のプロセスが使っている
    Busy,
    /// .lock を作れない
    Io(io::Error),
}

/// .lock を取る。再起動の重なりに備えて wait まで再試行する
pub fn acquire_lock(dir: &Path, wait: Duration) -> Result<DataDirLock, LockError> {
    let file =
        OpenOptions::new().create(true).truncate(false).write(true).open(dir.join(LOCK_FILE)).map_err(LockError::Io)?;
    let deadline = Instant::now() + wait;
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(DataDirLock { _file: file }),
            Err(TryLockError::WouldBlock) if Instant::now() < deadline => thread::sleep(Duration::from_millis(100)),
            Err(TryLockError::WouldBlock) => return Err(LockError::Busy),
            Err(TryLockError::Error(error)) => return Err(LockError::Io(error)),
        }
    }
}
