//! DB からの一方向の書き出し。既存ファイルを開いて上書きせず、固定した work 内で置換する。
use std::fs::File;
use std::io::{self, Write};
use std::path::Path;

const NAME: &str = "MEMORY.generated.md";

fn fill(mut file: File, body: &str) -> io::Result<()> {
    file.write_all(body.as_bytes())?;
    file.sync_all()
}

#[cfg(windows)]
fn hold_directory(path: &Path) -> io::Result<File> {
    use super::snapshot::Snapshot;
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ, FILE_SHARE_WRITE,
    };
    // FILE_SHARE_DELETE を付けず、置換まで各ディレクトリの改名・削除を止める。
    let file = File::options()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    if !Snapshot::of(&file)?.is_plain_dir() {
        return Err(super::unsafe_memory("linked memory directory"));
    }
    Ok(file)
}

#[cfg(windows)]
pub(in crate::infrastructure::workspace) fn write(agents: &Path, owner: &str, body: &str) -> io::Result<()> {
    use super::snapshot::Snapshot;
    use std::fs;
    use std::os::windows::fs::OpenOptionsExt;
    let _agents = hold_directory(agents)?;
    let _owner = hold_directory(&agents.join(owner))?;
    let work = agents.join(owner).join("work");
    let _work = hold_directory(&work)?;
    let destination = work.join(NAME);
    match Snapshot::at(&destination) {
        Ok(target) if !target.is_single_regular_file() => return Err(super::unsafe_memory("linked memory export")),
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
        _ => (),
    }
    let temp = work.join(format!(".{NAME}.{}", uuid::Uuid::new_v4()));
    let file = File::options().write(true).create_new(true).share_mode(0).open(&temp)?;
    let result = fill(file, body).and_then(|()| fs::rename(&temp, destination));
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

#[cfg(unix)]
pub(in crate::infrastructure::workspace) fn write(agents: &Path, owner: &str, body: &str) -> io::Result<()> {
    use nix::fcntl::{open, openat, renameat, OFlag};
    use nix::sys::stat::Mode;
    use nix::unistd::{unlinkat, UnlinkatFlags};
    let dirs = OFlag::O_DIRECTORY | OFlag::O_NOFOLLOW | OFlag::O_CLOEXEC | OFlag::O_RDONLY;
    let root = open(agents, dirs, Mode::empty())?;
    let agent = openat(&root, owner, dirs, Mode::empty())?;
    let work = openat(&agent, "work", dirs, Mode::empty())?;
    let temp = format!(".{NAME}.{}", uuid::Uuid::new_v4());
    let flags = OFlag::O_WRONLY | OFlag::O_CREAT | OFlag::O_EXCL | OFlag::O_CLOEXEC | OFlag::O_NOFOLLOW;
    let fd = openat(&work, temp.as_str(), flags, Mode::S_IRUSR | Mode::S_IWUSR)?;
    let result =
        fill(File::from(fd), body).and_then(|()| renameat(&work, temp.as_str(), &work, NAME).map_err(io::Error::from));
    if result.is_err() {
        let _ = unlinkat(&work, temp.as_str(), UnlinkatFlags::NoRemoveDir);
    }
    result
}
