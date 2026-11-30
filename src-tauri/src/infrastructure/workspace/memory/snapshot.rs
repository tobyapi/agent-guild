use std::fs::{File, Metadata};
use std::io;
use std::path::Path;

/// File type, identity and link count sampled from the same filesystem object.
pub(super) struct Snapshot {
    pub(super) metadata: Metadata,
    pub(super) identity: (u64, u64),
    links: u64,
}

impl Snapshot {
    pub(super) fn is_plain_dir(&self) -> bool {
        self.metadata.is_dir() && !self.is_link()
    }

    pub(super) fn is_single_regular_file(&self) -> bool {
        self.metadata.is_file() && !self.is_link() && self.links == 1
    }

    #[cfg(unix)]
    fn is_link(&self) -> bool {
        self.metadata.file_type().is_symlink()
    }

    #[cfg(windows)]
    fn is_link(&self) -> bool {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;

        self.metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }
}

#[cfg(unix)]
impl Snapshot {
    fn from_metadata(metadata: Metadata) -> Self {
        use std::os::unix::fs::MetadataExt;

        Self { identity: (metadata.dev(), metadata.ino()), links: metadata.nlink(), metadata }
    }

    pub(super) fn of(file: &File) -> io::Result<Self> {
        file.metadata().map(Self::from_metadata)
    }

    pub(super) fn at(path: &Path) -> io::Result<Self> {
        std::fs::symlink_metadata(path).map(Self::from_metadata)
    }
}

#[cfg(windows)]
impl Snapshot {
    pub(super) fn of(file: &File) -> io::Result<Self> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION};

        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: file owns the live handle, and info is writable for the duration of the call.
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let index = (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow);
        Ok(Self {
            metadata: file.metadata()?,
            identity: (u64::from(info.dwVolumeSerialNumber), index),
            links: u64::from(info.nNumberOfLinks),
        })
    }

    pub(super) fn at(path: &Path) -> io::Result<Self> {
        use std::fs::OpenOptions;
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES,
        };

        let file = OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)?;
        Self::of(&file)
    }
}
