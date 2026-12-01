//! エージェントが書ける木を、リンクや特殊ファイルをたどらずに書き出す。

use std::io;
use std::path::Path;

fn unsafe_entry(path: &Path, detail: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, format!("unsafe source entry {}: {detail}", path.display()))
}

#[cfg(unix)]
mod platform {
    use std::ffi::{CString, OsStr, OsString};
    use std::fs::{self, File, Metadata, OpenOptions};
    use std::io::{self, Write};
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::fs::MetadataExt;
    use std::os::unix::io::{AsRawFd, FromRawFd, RawFd};
    use std::path::{Path, PathBuf};

    use nix::libc;

    use super::unsafe_entry;

    #[derive(Clone, Copy, Debug, Eq, PartialEq)]
    enum Kind {
        Directory,
        Regular,
        Other,
    }

    #[derive(Clone, Copy, Debug, Eq, PartialEq)]
    struct EntrySnapshot {
        identity: (u64, u64),
        kind: Kind,
        links: u64,
    }

    impl EntrySnapshot {
        fn at(parent: RawFd, name: &OsStr) -> io::Result<Self> {
            let name = c_string(name)?;
            // SAFETY: `name` is NUL-terminated, `parent` remains open, and `info` is writable.
            let mut info = unsafe { std::mem::zeroed::<libc::stat>() };
            if unsafe { libc::fstatat(parent, name.as_ptr(), &mut info, libc::AT_SYMLINK_NOFOLLOW) } < 0 {
                return Err(io::Error::last_os_error());
            }
            let kind = match info.st_mode & libc::S_IFMT {
                libc::S_IFDIR => Kind::Directory,
                libc::S_IFREG => Kind::Regular,
                _ => Kind::Other,
            };
            Ok(Self {
                identity: (info.st_dev as u64, info.st_ino as u64),
                kind,
                links: info.st_nlink as u64,
            })
        }

        fn from_metadata(metadata: &Metadata) -> Self {
            let kind = if metadata.file_type().is_symlink() {
                Kind::Other
            } else if metadata.is_dir() {
                Kind::Directory
            } else if metadata.is_file() {
                Kind::Regular
            } else {
                Kind::Other
            };
            Self { identity: (metadata.dev(), metadata.ino()), kind, links: metadata.nlink() }
        }

        fn matches(self, opened: &OpenedSnapshot) -> bool {
            self.identity == opened.identity && self.kind == opened.kind && self.links == opened.links
        }
    }

    #[derive(Clone, Copy, Debug, Eq, PartialEq)]
    struct OpenedSnapshot {
        identity: (u64, u64),
        kind: Kind,
        links: u64,
        state: (u64, i64, i64, i64, i64),
    }

    impl OpenedSnapshot {
        fn of(file: &File) -> io::Result<Self> {
            let metadata = file.metadata()?;
            let entry = EntrySnapshot::from_metadata(&metadata);
            Ok(Self {
                identity: entry.identity,
                kind: entry.kind,
                links: entry.links,
                state: (
                    metadata.len(),
                    metadata.mtime(),
                    metadata.mtime_nsec(),
                    metadata.ctime(),
                    metadata.ctime_nsec(),
                ),
            })
        }

        fn is_plain_dir(self) -> bool {
            self.kind == Kind::Directory
        }

        fn is_single_regular_file(self) -> bool {
            self.kind == Kind::Regular && self.links == 1
        }
    }

    pub(super) struct SourceRoot {
        directory: File,
        canonical: PathBuf,
        snapshot: OpenedSnapshot,
    }

    impl SourceRoot {
        pub(super) fn open(path: &Path) -> io::Result<Self> {
            let original = open_directory(libc::AT_FDCWD, path.as_os_str())?;
            let original_snapshot = OpenedSnapshot::of(&original)?;
            if !original_snapshot.is_plain_dir() {
                return Err(unsafe_entry(path, "data root is not a plain directory"));
            }

            let canonical = fs::canonicalize(path)?;
            let directory = open_directory(libc::AT_FDCWD, canonical.as_os_str())?;
            let snapshot = OpenedSnapshot::of(&directory)?;
            if snapshot != original_snapshot {
                return Err(unsafe_entry(path, "data root is linked or changed"));
            }
            let source = Self { directory, canonical, snapshot };
            source.verify_root()?;
            Ok(source)
        }

        pub(super) fn copy_dir(&self, name: &str, target: &Path) -> io::Result<bool> {
            self.verify_root()?;
            let name = OsStr::new(name);
            let entry = match EntrySnapshot::at(self.directory.as_raw_fd(), name) {
                Ok(entry) => entry,
                Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
                Err(error) => return Err(error),
            };
            if entry.kind != Kind::Directory {
                return Err(unsafe_entry(&self.canonical.join(name), "expected a plain directory"));
            }
            copy_directory(&self.directory, &self.canonical, name, target, entry, &self.canonical)?;
            self.verify_root()?;
            Ok(true)
        }

        fn verify_root(&self) -> io::Result<()> {
            if OpenedSnapshot::of(&self.directory)? != self.snapshot {
                return Err(unsafe_entry(&self.canonical, "data root changed during export"));
            }
            verify_displayed_path(&self.canonical, &self.canonical, &self.snapshot)
        }
    }

    fn copy_directory(
        parent: &File,
        parent_path: &Path,
        name: &OsStr,
        target: &Path,
        entry: EntrySnapshot,
        root: &Path,
    ) -> io::Result<()> {
        let path = parent_path.join(name);
        let directory = open_directory(parent.as_raw_fd(), name)?;
        let before = OpenedSnapshot::of(&directory)?;
        if !before.is_plain_dir() || !entry.matches(&before) {
            return Err(unsafe_entry(&path, "directory is linked, special, or changed"));
        }
        verify_displayed_path(&path, root, &before)?;

        fs::create_dir(target)?;
        for name in entry_names(&path)? {
            copy_entry(&directory, &path, &name, &target.join(&name), root)?;
        }

        if OpenedSnapshot::of(&directory)? != before
            || EntrySnapshot::at(parent.as_raw_fd(), name)? != entry
        {
            return Err(unsafe_entry(&path, "directory changed during export"));
        }
        verify_displayed_path(&path, root, &before)
    }

    fn copy_entry(parent: &File, parent_path: &Path, name: &OsStr, target: &Path, root: &Path) -> io::Result<()> {
        let path = parent_path.join(name);
        let entry = EntrySnapshot::at(parent.as_raw_fd(), name)?;
        match entry.kind {
            Kind::Directory => copy_directory(parent, parent_path, name, target, entry, root),
            Kind::Regular if entry.links == 1 => copy_file(parent, &path, name, target, entry, root),
            _ => Err(unsafe_entry(&path, "entry is linked, multiply linked, or not a regular file")),
        }
    }

    fn copy_file(
        parent: &File,
        path: &Path,
        name: &OsStr,
        target: &Path,
        entry: EntrySnapshot,
        root: &Path,
    ) -> io::Result<()> {
        let mut source = open_regular_file(parent.as_raw_fd(), name)?;
        let before = OpenedSnapshot::of(&source)?;
        if !before.is_single_regular_file() || !entry.matches(&before) {
            return Err(unsafe_entry(path, "file is linked, special, or changed"));
        }
        verify_displayed_path(path, root, &before)?;
        let permissions = source.metadata()?.permissions();

        let mut destination = OpenOptions::new().write(true).create_new(true).open(target)?;
        io::copy(&mut source, &mut destination)?;
        destination.flush()?;

        if OpenedSnapshot::of(&source)? != before
            || EntrySnapshot::at(parent.as_raw_fd(), name)? != entry
        {
            return Err(unsafe_entry(path, "file changed during export"));
        }
        verify_displayed_path(path, root, &before)?;
        fs::set_permissions(target, permissions)
    }

    fn entry_names(path: &Path) -> io::Result<Vec<OsString>> {
        fs::read_dir(path)?.map(|entry| entry.map(|entry| entry.file_name())).collect()
    }

    fn verify_displayed_path(path: &Path, root: &Path, opened: &OpenedSnapshot) -> io::Result<()> {
        let metadata = fs::symlink_metadata(path)?;
        if !EntrySnapshot::from_metadata(&metadata).matches(opened) {
            return Err(unsafe_entry(path, "path no longer names the opened source"));
        }
        let canonical = fs::canonicalize(path)?;
        if !canonical.starts_with(root) {
            return Err(unsafe_entry(path, "path escapes the data root"));
        }
        Ok(())
    }

    fn open_directory(parent: RawFd, name: &OsStr) -> io::Result<File> {
        open_at(
            parent,
            name,
            libc::O_RDONLY | libc::O_CLOEXEC | libc::O_DIRECTORY | libc::O_NOFOLLOW,
        )
    }

    fn open_regular_file(parent: RawFd, name: &OsStr) -> io::Result<File> {
        open_at(
            parent,
            name,
            libc::O_RDONLY | libc::O_CLOEXEC | libc::O_NOFOLLOW | libc::O_NONBLOCK,
        )
    }

    fn open_at(parent: RawFd, name: &OsStr, flags: libc::c_int) -> io::Result<File> {
        let name = c_string(name)?;
        // SAFETY: `name` is NUL-terminated and `parent` is either AT_FDCWD or a live directory descriptor.
        let descriptor = unsafe { libc::openat(parent, name.as_ptr(), flags) };
        if descriptor < 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: `openat` returned a new descriptor, transferred exactly once to `File`.
        Ok(unsafe { File::from_raw_fd(descriptor) })
    }

    fn c_string(name: &OsStr) -> io::Result<CString> {
        CString::new(name.as_bytes())
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "source path contains NUL"))
    }
}

#[cfg(windows)]
mod platform {
    use std::fs::{self, File, OpenOptions};
    use std::io::{self, Write};
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    use std::os::windows::io::AsRawHandle;
    use std::path::{Path, PathBuf};

    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_REPARSE_POINT,
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ,
    };

    use super::unsafe_entry;

    #[derive(Clone, Copy, Debug, Eq, PartialEq)]
    enum Kind {
        Directory,
        Regular,
        Other,
    }

    #[derive(Clone, Copy, Debug, Eq, PartialEq)]
    struct Snapshot {
        identity: (u64, u64),
        kind: Kind,
        links: u64,
        state: (u64, u64, u32),
    }

    impl Snapshot {
        fn of(file: &File) -> io::Result<Self> {
            let metadata = file.metadata()?;
            let mut info = BY_HANDLE_FILE_INFORMATION::default();
            // SAFETY: `file` owns the live handle and `info` is writable for this call.
            if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
                return Err(io::Error::last_os_error());
            }
            let index = (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow);
            let written = (u64::from(info.ftLastWriteTime.dwHighDateTime) << 32)
                | u64::from(info.ftLastWriteTime.dwLowDateTime);
            let kind = if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                Kind::Other
            } else if metadata.is_dir() {
                Kind::Directory
            } else if metadata.is_file() {
                Kind::Regular
            } else {
                Kind::Other
            };
            Ok(Self {
                identity: (u64::from(info.dwVolumeSerialNumber), index),
                kind,
                links: u64::from(info.nNumberOfLinks),
                state: (metadata.len(), written, info.dwFileAttributes),
            })
        }

        fn at(path: &Path) -> io::Result<Self> {
            Self::of(&open_entry(path)?)
        }

        fn is_plain_dir(self) -> bool {
            self.kind == Kind::Directory
        }

        fn is_single_regular_file(self) -> bool {
            self.kind == Kind::Regular && self.links == 1
        }
    }

    pub(super) struct SourceRoot {
        directory: File,
        canonical: PathBuf,
        snapshot: Snapshot,
    }

    impl SourceRoot {
        pub(super) fn open(path: &Path) -> io::Result<Self> {
            let original = open_entry(path)?;
            let original_snapshot = Snapshot::of(&original)?;
            if !original_snapshot.is_plain_dir() {
                return Err(unsafe_entry(path, "data root is not a plain directory"));
            }

            let canonical = fs::canonicalize(path)?;
            let directory = open_entry(&canonical)?;
            let snapshot = Snapshot::of(&directory)?;
            if snapshot != original_snapshot {
                return Err(unsafe_entry(path, "data root is linked or changed"));
            }
            let source = Self { directory, canonical, snapshot };
            source.verify_root()?;
            Ok(source)
        }

        pub(super) fn copy_dir(&self, name: &str, target: &Path) -> io::Result<bool> {
            self.verify_root()?;
            let path = self.canonical.join(name);
            let directory = match open_entry(&path) {
                Ok(directory) => directory,
                Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
                Err(error) => return Err(error),
            };
            let snapshot = Snapshot::of(&directory)?;
            if !snapshot.is_plain_dir() {
                return Err(unsafe_entry(&path, "expected a plain directory"));
            }
            copy_directory(directory, &path, target, snapshot, &self.canonical)?;
            self.verify_root()?;
            Ok(true)
        }

        fn verify_root(&self) -> io::Result<()> {
            if Snapshot::of(&self.directory)? != self.snapshot {
                return Err(unsafe_entry(&self.canonical, "data root changed during export"));
            }
            verify_displayed_path(&self.canonical, &self.canonical, &self.snapshot)
        }
    }

    fn copy_directory(
        directory: File,
        path: &Path,
        target: &Path,
        before: Snapshot,
        root: &Path,
    ) -> io::Result<()> {
        verify_displayed_path(path, root, &before)?;
        fs::create_dir(target)?;
        for entry in fs::read_dir(path)? {
            let entry = entry?;
            copy_entry(&entry.path(), &target.join(entry.file_name()), root)?;
        }
        if Snapshot::of(&directory)? != before {
            return Err(unsafe_entry(path, "directory changed during export"));
        }
        verify_displayed_path(path, root, &before)
    }

    fn copy_entry(path: &Path, target: &Path, root: &Path) -> io::Result<()> {
        let source = open_entry(path)?;
        let snapshot = Snapshot::of(&source)?;
        match snapshot.kind {
            Kind::Directory => copy_directory(source, path, target, snapshot, root),
            Kind::Regular if snapshot.links == 1 => copy_file(source, path, target, snapshot, root),
            _ => Err(unsafe_entry(path, "entry is linked, multiply linked, or not a regular file")),
        }
    }

    fn copy_file(mut source: File, path: &Path, target: &Path, before: Snapshot, root: &Path) -> io::Result<()> {
        if !before.is_single_regular_file() {
            return Err(unsafe_entry(path, "file is linked, multiply linked, or special"));
        }
        verify_displayed_path(path, root, &before)?;
        let permissions = source.metadata()?.permissions();

        let mut destination = OpenOptions::new().write(true).create_new(true).open(target)?;
        io::copy(&mut source, &mut destination)?;
        destination.flush()?;

        if Snapshot::of(&source)? != before {
            return Err(unsafe_entry(path, "file changed during export"));
        }
        verify_displayed_path(path, root, &before)?;
        fs::set_permissions(target, permissions)
    }

    fn verify_displayed_path(path: &Path, root: &Path, opened: &Snapshot) -> io::Result<()> {
        if Snapshot::at(path)? != *opened {
            return Err(unsafe_entry(path, "path no longer names the opened source"));
        }
        let canonical = fs::canonicalize(path)?;
        if !canonical.starts_with(root) {
            return Err(unsafe_entry(path, "path escapes the data root"));
        }
        Ok(())
    }

    fn open_entry(path: &Path) -> io::Result<File> {
        OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)
    }
}

#[cfg(not(any(unix, windows)))]
mod platform {
    use std::io;
    use std::path::Path;

    pub(super) struct SourceRoot;

    impl SourceRoot {
        pub(super) fn open(_path: &Path) -> io::Result<Self> {
            Err(io::Error::new(io::ErrorKind::Unsupported, "secure data export is unsupported on this platform"))
        }

        pub(super) fn copy_dir(&self, _name: &str, _target: &Path) -> io::Result<bool> {
            unreachable!("SourceRoot cannot be constructed on this platform")
        }
    }
}

pub(super) use platform::SourceRoot;
