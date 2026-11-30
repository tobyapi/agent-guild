//! エージェントの作業場所（Workspace の実装。design.md §11）:
//!   agents/<id>/work/            エージェントの作業場所（cwd）。MEMORY.md と成果物
//!   agents/<id>/state/<backend>/ ランナーのアダプタの管理領域。実行のたびに作り直す
//!   tools/<purpose>/work・state/  エージェントに属さない一度きりの実行（アイコンの枠の生成）の作業場所

use std::fs::{self, File, Metadata};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

#[cfg(unix)]
use std::ffi::CString;
#[cfg(unix)]
use std::os::unix::ffi::OsStrExt;
#[cfg(unix)]
use std::os::unix::fs::MetadataExt as _;
#[cfg(unix)]
use std::os::unix::io::{AsRawFd, FromRawFd};
#[cfg(windows)]
use std::fs::OpenOptions;
#[cfg(windows)]
use std::os::windows::fs::{MetadataExt as _, OpenOptionsExt as _};

use guild_application::ports::{Workspace, WorkspacePaths};
use guild_application::{AppError, AppResult};
use guild_domain::ids::AgentId;

use super::data_dir::{safe_component, AGENTS_DIR};
use super::file_manager;

mod messages;

const MEMORY_FILE: &str = "MEMORY.md";
/// ランナーのファイル読み取りと同じ上限。プロンプトへ渡す前に、ファイルそのものの読み取りを制限する。
pub(super) const MAX_MEMORY_BYTES: u64 = 32 * 1024;
/// エージェントに属さない実行の作業場所の置き場所（データフォルダの直下）
const TOOLS_DIR: &str = "tools";
/// Windows で使用中のファイルが消せないときの再試行
const REMOVE_ATTEMPTS: u32 = 5;
const REMOVE_INTERVAL: Duration = Duration::from_millis(200);

pub struct FsWorkspace {
    agents_root: PathBuf,
    tools_root: PathBuf,
}

impl FsWorkspace {
    pub fn new(data_dir: &Path) -> Self {
        Self { agents_root: data_dir.join(AGENTS_DIR), tools_root: data_dir.join(TOOLS_DIR) }
    }

    /// エージェント ID は自分で発行した UUID だが、画面から届いた文字列でもあるので、フォルダ名に使える形にしてから使う
    /// （".." や区切りを含む ID で agents/ の外を指させない。UUID はそのまま）
    fn root(&self, agent: &AgentId) -> PathBuf {
        self.agents_root.join(safe_component(agent.as_str()))
    }
}

/// エージェントの作業場所。コマンドから本文中の相対パスをたどるときも、ランナーと同じ場所を使う。
pub fn agent_work_dir(data_dir: &Path, agent: &AgentId) -> PathBuf {
    data_dir.join(AGENTS_DIR).join(safe_component(agent.as_str())).join("work")
}

impl Workspace for FsWorkspace {
    fn run_paths(&self, agent: &AgentId, backend: &str) -> WorkspacePaths {
        let state = self.root(agent).join("state").join(safe_component(backend));
        WorkspacePaths { work: self.work_dir(agent), state }
    }

    fn prepare_scratch(&self, purpose: &str, backend: &str) -> AppResult<WorkspacePaths> {
        let root = self.tools_root.join(safe_component(purpose));
        prepare_dirs(root.join("work"), root.join("state").join(safe_component(backend)))
    }

    fn work_dir(&self, agent: &AgentId) -> PathBuf {
        self.root(agent).join("work")
    }

    fn read_memory(&self, agent: &AgentId) -> AppResult<String> {
        let component = safe_component(agent.as_str());
        match read_memory_file(&self.agents_root, &component, &self.work_dir(agent)) {
            Ok(text) => Ok(text),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
            Err(error) => Err(storage(error)),
        }
    }
    fn remove(&self, agent: &AgentId) -> AppResult<()> {
        let root = self.root(agent);
        let mut attempt = 1;
        loop {
            match fs::remove_dir_all(&root) {
                Ok(()) => return Ok(()),
                Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
                Err(_) if attempt < REMOVE_ATTEMPTS => thread::sleep(REMOVE_INTERVAL),
                Err(error) => return Err(storage(error)),
            }
            attempt += 1;
        }
    }

    fn reveal(&self, agent: &AgentId) -> AppResult<()> {
        let work = self.work_dir(agent);
        fs::create_dir_all(&work).map_err(storage)?;
        file_manager::reveal(&work).map_err(|e| AppError::Storage(messages::cannot_reveal(&e)))
    }
}

/// モデルが書ける作業場所から、リンクや特殊ファイルを特権プロセスでたどらずにメモを読む。
fn read_memory_file(agents_root: &Path, agent_component: &str, work_dir: &Path) -> io::Result<String> {
    let path = work_dir.join(MEMORY_FILE);
    let (mut file, workspace) = open_memory_no_follow(work_dir, &path)?;
    let workspace_metadata = workspace.metadata()?;
    let opened = file.metadata()?;
    check_memory_path(agents_root, agent_component, work_dir, &path, &workspace_metadata, &opened)?;
    if opened.len() > MAX_MEMORY_BYTES {
        return Err(unsafe_memory("MEMORY.md exceeds 32 KiB"));
    }

    let mut bytes = Vec::with_capacity(opened.len() as usize);
    file.by_ref().take(MAX_MEMORY_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_MEMORY_BYTES {
        return Err(unsafe_memory("MEMORY.md exceeds 32 KiB"));
    }

    // 読み取り中の差し替えやハードリンク追加も、プロンプトへ入れる前にもう一度拒否する。
    let workspace_after = workspace.metadata()?;
    let opened_after = file.metadata()?;
    if !same_file(&workspace_metadata, &workspace_after) || !same_file(&opened, &opened_after) {
        return Err(unsafe_memory("MEMORY.md changed while it was being read"));
    }
    check_memory_path(agents_root, agent_component, work_dir, &path, &workspace_after, &opened_after)?;
    String::from_utf8(bytes).map_err(|_| unsafe_memory("MEMORY.md is not valid UTF-8"))
}

/// 作業フォルダをハンドルで固定し、その直下だけを no-follow で開く。
#[cfg(unix)]
fn open_memory_no_follow(work_dir: &Path, _path: &Path) -> io::Result<(File, File)> {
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
    use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT};

    let workspace = OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(work_dir)?;
    let file = OpenOptions::new().read(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT).open(path)?;
    Ok((file, workspace))
}

fn check_memory_path(
    agents_root: &Path,
    agent_component: &str,
    work_dir: &Path,
    path: &Path,
    opened_workspace: &Metadata,
    opened_file: &Metadata,
) -> io::Result<()> {
    let checked_workspace = fs::symlink_metadata(work_dir)?;
    if !opened_workspace.is_dir()
        || is_link(opened_workspace)
        || !checked_workspace.is_dir()
        || is_link(&checked_workspace)
        || !same_file(opened_workspace, &checked_workspace)
    {
        return Err(unsafe_memory("workspace is linked or changed"));
    }

    let checked_file = fs::symlink_metadata(path)?;
    if !safe_regular_file(opened_file)
        || !safe_regular_file(&checked_file)
        || !same_file(opened_file, &checked_file)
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

fn safe_regular_file(metadata: &Metadata) -> bool {
    metadata.is_file() && !is_link(metadata) && single_link(metadata)
}

#[cfg(unix)]
fn is_link(metadata: &Metadata) -> bool {
    metadata.file_type().is_symlink()
}

#[cfg(windows)]
fn is_link(metadata: &Metadata) -> bool {
    use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;

    metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(unix)]
fn single_link(metadata: &Metadata) -> bool {
    metadata.nlink() == 1
}

#[cfg(windows)]
fn single_link(metadata: &Metadata) -> bool {
    metadata.number_of_links() == Some(1)
}

#[cfg(unix)]
fn same_file(left: &Metadata, right: &Metadata) -> bool {
    left.dev() == right.dev() && left.ino() == right.ino()
}

#[cfg(windows)]
fn same_file(left: &Metadata, right: &Metadata) -> bool {
    left.volume_serial_number()
        .zip(left.file_index())
        .zip(right.volume_serial_number().zip(right.file_index()))
        .is_some_and(|((left_volume, left_index), (right_volume, right_index))| {
            left_volume == right_volume && left_index == right_index
        })
}

fn unsafe_memory(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

/// work/ を作り、state/ を作り直す
fn prepare_dirs(work: PathBuf, state: PathBuf) -> AppResult<WorkspacePaths> {
    fs::create_dir_all(&work).map_err(storage)?;
    if state.exists() {
        fs::remove_dir_all(&state).map_err(storage)?;
    }
    fs::create_dir_all(&state).map_err(storage)?;
    Ok(WorkspacePaths { work, state })
}

fn storage(error: io::Error) -> AppError {
    AppError::Storage(messages::operation_failed(&error))
}
