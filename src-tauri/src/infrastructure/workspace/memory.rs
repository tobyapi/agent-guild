use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

use super::{MAX_MEMORY_BYTES, MEMORY_FILE};
use snapshot::Snapshot;

pub(super) mod generated;
mod snapshot;

/// モデルが書ける作業場所から、リンクや特殊ファイルを特権プロセスでたどらずにメモを読む。
pub(super) fn read_memory_file(agents_root: &Path, agent_component: &str, work_dir: &Path) -> io::Result<String> {
    let path = work_dir.join(MEMORY_FILE);
    let (mut file, workspace) = open_memory_no_follow(work_dir, &path)?;
    let workspace_metadata = Snapshot::of(&workspace)?;
    let opened = Snapshot::of(&file)?;
    check_memory_path(agents_root, agent_component, work_dir, &path, &workspace_metadata, &opened)?;

    // プロンプトに入るのは末尾だけなので、大きいメモは開いたハンドルのまま末尾の上限分だけを読む。
    let len = opened.metadata.len();
    let skipped = len.saturating_sub(MAX_MEMORY_BYTES);
    if skipped > 0 {
        file.seek(SeekFrom::Start(skipped))?;
    }
    let mut bytes = Vec::with_capacity(len.min(MAX_MEMORY_BYTES) as usize);
    file.by_ref().take(MAX_MEMORY_BYTES).read_to_end(&mut bytes)?;
    if skipped > 0 {
        drop_partial_leading_char(&mut bytes);
    }

    // 読み取り中の差し替えやハードリンク追加も、プロンプトへ入れる前にもう一度拒否する。
    let workspace_after = Snapshot::of(&workspace)?;
    let opened_after = Snapshot::of(&file)?;
    if workspace_metadata.identity != workspace_after.identity || opened.identity != opened_after.identity {
        return Err(unsafe_memory("MEMORY.md changed while it was being read"));
    }
    check_memory_path(agents_root, agent_component, work_dir, &path, &workspace_after, &opened_after)?;
    String::from_utf8(bytes).map_err(|_| unsafe_memory("MEMORY.md is not valid UTF-8"))
}

fn check_memory_path(
    agents_root: &Path,
    agent_component: &str,
    work_dir: &Path,
    path: &Path,
    opened_workspace: &Snapshot,
    opened_file: &Snapshot,
) -> io::Result<()> {
    let checked_workspace = Snapshot::at(work_dir)?;
    if !opened_workspace.is_plain_dir()
        || !checked_workspace.is_plain_dir()
        || opened_workspace.identity != checked_workspace.identity
    {
        return Err(unsafe_memory("workspace is linked or changed"));
    }

    let checked_file = Snapshot::at(path)?;
    if !opened_file.is_single_regular_file()
        || !checked_file.is_single_regular_file()
        || opened_file.identity != checked_file.identity
    {
        return Err(unsafe_memory("MEMORY.md is linked, special, or changed"));
    }

    let canonical_root = fs::canonicalize(agents_root)?;
    let canonical_workspace = fs::canonicalize(work_dir)?;
    let canonical_file = fs::canonicalize(path)?;
    let expected_workspace = canonical_root.join(agent_component).join("work");
    if canonical_workspace != expected_workspace || canonical_file.parent() != Some(canonical_workspace.as_path()) {
        return Err(unsafe_memory("MEMORY.md is outside its workspace"));
    }
    Ok(())
}

/// 途中から読んだとき、先頭に残った UTF-8 の続きバイト（最大3つ）を捨てる。
fn drop_partial_leading_char(bytes: &mut Vec<u8>) {
    let partial = bytes.iter().take(3).take_while(|&&byte| byte & 0b1100_0000 == 0b1000_0000).count();
    bytes.drain(..partial);
}

fn unsafe_memory(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

/// 作業フォルダをハンドルで固定し、その直下だけを no-follow で開く。
#[cfg(unix)]
fn open_memory_no_follow(work_dir: &Path, _path: &Path) -> io::Result<(File, File)> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::io::{AsRawFd, FromRawFd};

    let work = CString::new(work_dir.as_os_str().as_bytes())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "workspace path contains NUL"))?;
    let dir_flags = nix::libc::O_RDONLY | nix::libc::O_CLOEXEC | nix::libc::O_DIRECTORY | nix::libc::O_NOFOLLOW;
    // SAFETY: `work` is a live NUL-terminated path and the returned descriptor is owned below.
    let workspace_fd = unsafe { nix::libc::open(work.as_ptr(), dir_flags) };
    if workspace_fd < 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: `open` returned a new descriptor, transferred exactly once to `File`.
    let workspace = unsafe { File::from_raw_fd(workspace_fd) };
    let file_flags = nix::libc::O_RDONLY | nix::libc::O_CLOEXEC | nix::libc::O_NOFOLLOW | nix::libc::O_NONBLOCK;
    // SAFETY: the fixed file name is NUL-terminated and `workspace` keeps the directory descriptor alive.
    let file_fd = unsafe { nix::libc::openat(workspace.as_raw_fd(), c"MEMORY.md".as_ptr(), file_flags) };
    if file_fd < 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: `openat` returned a new descriptor, transferred exactly once to `File`.
    Ok((unsafe { File::from_raw_fd(file_fd) }, workspace))
}

/// Windows は reparse point 自体を開き、後続の種別・実体比較で通常ファイル以外を拒否する。
#[cfg(windows)]
fn open_memory_no_follow(work_dir: &Path, path: &Path) -> io::Result<(File, File)> {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT};

    let workspace = OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(work_dir)?;
    let file = OpenOptions::new().read(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT).open(path)?;
    Ok((file, workspace))
}
