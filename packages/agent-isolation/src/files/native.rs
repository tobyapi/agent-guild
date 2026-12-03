use crate::contract::Code;
use std::fs::{File, OpenOptions};
use std::mem::size_of;
use std::os::windows::{
    fs::OpenOptionsExt,
    io::{AsRawHandle, FromRawHandle},
};
use std::ptr::{null, null_mut};
use windows_sys::Wdk::{Foundation::OBJECT_ATTRIBUTES, Storage::FileSystem::*};
use windows_sys::Win32::{
    Foundation::{
        OBJ_DONT_REPARSE, STATUS_DELETE_PENDING, STATUS_FILE_LOCK_CONFLICT,
        STATUS_LOCK_NOT_GRANTED, STATUS_OBJECT_NAME_COLLISION, STATUS_OBJECT_NAME_NOT_FOUND,
        STATUS_OBJECT_PATH_NOT_FOUND, STATUS_SHARING_VIOLATION, UNICODE_STRING,
    },
    Storage::FileSystem::*,
    System::{WindowsProgramming::DRIVE_FIXED, IO::IO_STATUS_BLOCK},
};

pub(super) fn volume(drive: &str) -> Result<File, Code> {
    let wide: Vec<u16> = drive.encode_utf16().chain([0]).collect();
    // SAFETY: wide is NUL-terminated.
    if unsafe { GetDriveTypeW(wide.as_ptr()) } != DRIVE_FIXED {
        return Err(Code::Denied);
    }
    let file = OpenOptions::new()
        .access_mode(FILE_TRAVERSE | FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(drive)
        .map_err(|_| Code::Denied)?;
    let mut fs_name = [0u16; 32];
    // SAFETY: file lives across the call; only fs_name is requested.
    let ok = unsafe {
        GetVolumeInformationByHandleW(
            file.as_raw_handle(),
            null_mut(),
            0,
            null_mut(),
            null_mut(),
            null_mut(),
            fs_name.as_mut_ptr(),
            fs_name.len() as u32,
        )
    };
    let name = fs_name.split(|&unit| unit == 0).next().unwrap_or_default();
    if ok == 0 || !name.iter().copied().eq("NTFS".encode_utf16()) {
        return Err(Code::Denied);
    }
    identity(&file, drive, true)?;
    Ok(file)
}

pub(super) enum Access {
    Directory,
    Read,
    Create,
}

/// Open exactly one segment relative to a live directory handle, never following
/// reparses. The caller retains every directory until the operation completes.
pub(super) fn child(parent: &File, segment: &str, access: Access) -> Result<File, Code> {
    let mut wide: Vec<u16> = segment.encode_utf16().collect();
    let len = u16::try_from(wide.len() * 2).map_err(|_| Code::Denied)?;
    let mut name = UNICODE_STRING {
        Length: len,
        MaximumLength: len,
        Buffer: wide.as_mut_ptr(),
    };
    let attr = OBJECT_ATTRIBUTES {
        Length: size_of::<OBJECT_ATTRIBUTES>() as u32,
        RootDirectory: parent.as_raw_handle(),
        ObjectName: &mut name,
        Attributes: OBJ_DONT_REPARSE,
        ..Default::default()
    };
    let (rights, kind, disposition, share) = match access {
        Access::Directory => (
            FILE_TRAVERSE,
            FILE_DIRECTORY_FILE,
            FILE_OPEN,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
        ),
        Access::Read => (
            FILE_READ_DATA,
            FILE_NON_DIRECTORY_FILE,
            FILE_OPEN,
            FILE_SHARE_READ,
        ),
        Access::Create => (
            FILE_WRITE_DATA | DELETE,
            FILE_NON_DIRECTORY_FILE,
            FILE_CREATE,
            0,
        ),
    };
    let mut raw = null_mut();
    let mut status = IO_STATUS_BLOCK::default();
    // SAFETY: attr references one counted UTF-16 segment; all input pointers and
    // the parent remain live. A synchronous successful call returns an owned handle.
    let result = unsafe {
        NtCreateFile(
            &mut raw,
            rights | FILE_READ_ATTRIBUTES | SYNCHRONIZE,
            &attr,
            &mut status,
            null(),
            FILE_ATTRIBUTE_NORMAL,
            share,
            disposition,
            kind | FILE_OPEN_REPARSE_POINT | FILE_SYNCHRONOUS_IO_NONALERT,
            null(),
            0,
        )
    };
    if result < 0 {
        return Err(match result {
            STATUS_OBJECT_NAME_NOT_FOUND | STATUS_OBJECT_PATH_NOT_FOUND => Code::NotFound,
            STATUS_OBJECT_NAME_COLLISION => Code::Exists,
            STATUS_SHARING_VIOLATION
            | STATUS_DELETE_PENDING
            | STATUS_FILE_LOCK_CONFLICT
            | STATUS_LOCK_NOT_GRANTED => Code::Busy,
            _ => Code::Denied,
        });
    }
    Ok(unsafe { File::from_raw_handle(raw) })
}

pub(super) fn identity(file: &File, expected: &str, directory: bool) -> Result<(), Code> {
    let h = file.as_raw_handle();
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: file owns h and info is writable.
    if unsafe { GetFileInformationByHandle(h, &mut info) } == 0
        || info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DEVICE) != 0
        || (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0) != directory
        || (!directory && info.nNumberOfLinks != 1)
    {
        return Err(Code::Denied);
    }
    let mut buf = vec![0u16; 32768];
    // SAFETY: buf advertises its actual capacity in UTF-16 units.
    let n = unsafe {
        GetFinalPathNameByHandleW(h, buf.as_mut_ptr(), buf.len() as u32, FILE_NAME_NORMALIZED)
    } as usize;
    if n == 0 || n >= buf.len() {
        return Err(Code::Denied);
    }
    let actual = String::from_utf16(&buf[..n]).map_err(|_| Code::Denied)?;
    if actual.strip_prefix(r"\\?\") != Some(expected) {
        return Err(Code::Denied);
    }
    Ok(())
}

pub(super) fn delete_on_close(file: &File, delete: bool) -> Result<(), Code> {
    let disposition = FILE_DISPOSITION_INFO { DeleteFile: delete };
    // SAFETY: disposition matches the requested class and remains live.
    let ok = unsafe {
        SetFileInformationByHandle(
            file.as_raw_handle(),
            FileDispositionInfo,
            (&disposition as *const FILE_DISPOSITION_INFO).cast(),
            size_of::<FILE_DISPOSITION_INFO>() as u32,
        )
    };
    if ok == 0 {
        Err(Code::Io)
    } else {
        Ok(())
    }
}
