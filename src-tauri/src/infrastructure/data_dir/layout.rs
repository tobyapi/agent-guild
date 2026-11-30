use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use guild_domain::locale;

use super::{AGENTS_DIR, ATTACHMENTS_DIR, BACKGROUNDS_DIR, DB_FILE, FRAMES_DIR, LOCK_FILE, MARKER_FILE};

const TOOLS_DIR: &str = "tools";

#[derive(Debug)]
pub enum ManagedLayoutError {
    Linked(PathBuf),
    Inspect(PathBuf, io::Error),
}

pub fn managed_layout_message(error: &ManagedLayoutError) -> String {
    let path = match error {
        ManagedLayoutError::Linked(path) | ManagedLayoutError::Inspect(path, _) => path.display(),
    }
    .to_string();
    let detail = match error {
        ManagedLayoutError::Linked(_) => locale::pick([
            "リンクまたは reparse point",
            "link or reparse point",
            "链接或重解析点",
            "連結或重新解析點",
            "링크 또는 재분석 지점",
        ])
        .to_owned(),
        ManagedLayoutError::Inspect(_, error) => error.to_string(),
    };
    locale::pick([
        format!("管理しているデータに安全でないリンクがあります: {path}（{detail}）"),
        format!("Managed data contains an unsafe link: {path} ({detail})"),
        format!("托管数据包含不安全的链接：{path}（{detail}）"),
        format!("受管理的資料包含不安全的連結：{path}（{detail}）"),
        format!("관리 데이터에 안전하지 않은 링크가 있습니다: {path} ({detail})"),
    ])
}

/// 外から持ち込めるデータで、アプリがパスとして信頼する部分にリンクがないことを確かめる。
/// work/ の中身は利用者の成果物なので走査せず、バックエンドの隔離に任せる。
pub fn check_managed_layout(dir: &Path) -> Result<(), ManagedLayoutError> {
    for entry in checked_entries(dir)? {
        checked_metadata(&entry)?;
    }
    for name in [MARKER_FILE, DB_FILE, LOCK_FILE] {
        checked_metadata(&dir.join(name))?;
    }
    for name in [AGENTS_DIR, TOOLS_DIR] {
        check_workspace_layout(&dir.join(name))?;
    }
    for name in [ATTACHMENTS_DIR, FRAMES_DIR, BACKGROUNDS_DIR] {
        check_tree(&dir.join(name))?;
    }
    Ok(())
}

fn check_workspace_layout(root: &Path) -> Result<(), ManagedLayoutError> {
    let Some(metadata) = checked_metadata(root)? else {
        return Ok(());
    };
    if !metadata.is_dir() {
        return Ok(());
    }
    for owner in checked_entries(root)? {
        let Some(metadata) = checked_metadata(&owner)? else {
            continue;
        };
        if !metadata.is_dir() {
            continue;
        }
        checked_metadata(&owner.join("work"))?;
        let state = owner.join("state");
        if checked_metadata(&state)?.is_some_and(|metadata| metadata.is_dir()) {
            for backend in checked_entries(&state)? {
                check_tree(&backend)?;
            }
        }
    }
    Ok(())
}

fn check_tree(path: &Path) -> Result<(), ManagedLayoutError> {
    let Some(metadata) = checked_metadata(path)? else {
        return Ok(());
    };
    if metadata.is_dir() {
        for child in checked_entries(path)? {
            check_tree(&child)?;
        }
    }
    Ok(())
}

fn checked_entries(path: &Path) -> Result<Vec<PathBuf>, ManagedLayoutError> {
    fs::read_dir(path)
        .map_err(|error| ManagedLayoutError::Inspect(path.to_path_buf(), error))?
        .map(|entry| {
            entry
                .map(|entry| entry.path())
                .map_err(|error| ManagedLayoutError::Inspect(path.to_path_buf(), error))
        })
        .collect()
}

fn checked_metadata(path: &Path) -> Result<Option<fs::Metadata>, ManagedLayoutError> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(ManagedLayoutError::Inspect(path.to_path_buf(), error)),
    };
    if is_link(&metadata) {
        return Err(ManagedLayoutError::Linked(path.to_path_buf()));
    }
    Ok(Some(metadata))
}

#[cfg(not(windows))]
fn is_link(metadata: &fs::Metadata) -> bool {
    metadata.file_type().is_symlink()
}

#[cfg(windows)]
fn is_link(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;

    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    metadata.file_type().is_symlink() || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}
