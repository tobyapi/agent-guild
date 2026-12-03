use super::*;
#[path = "../../tests/support/mod.rs"]
mod support;
use serde_json::json;
use std::{
    fs,
    os::windows::fs::{symlink_dir, symlink_file, OpenOptionsExt},
    path::PathBuf,
};
use tempfile::TempDir;

struct Fixture {
    temp: TempDir,
    work: PathBuf,
    outside: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let temp = tempfile::tempdir().unwrap();
        let root = support::policy_path(temp.path());
        let work = root.join("work");
        let outside = root.join("other");
        fs::create_dir(&work).unwrap();
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("item"), "outside").unwrap();
        Self {
            temp,
            work,
            outside,
        }
    }
    fn policy(&self) -> PolicyV1 {
        serde_json::from_value(json!({
            "workspace": self.work, "read":{"roots":[self.work],"deny":[self.work.join("private")]},
            "write":{"roots":[self.work]},"network":{"mode":"off","destinations":[]},
            "env":{"fixed":{},"inheritAllow":[]}
        }))
        .unwrap()
    }
    fn session(&self) -> Session {
        Session::open(self.policy()).unwrap()
    }
    fn intact(&self) {
        assert_eq!(fs::read(self.outside.join("item")).unwrap(), b"outside");
        assert!(!self.outside.join("new").exists());
    }
}

fn read(s: &Session, path: &str) -> Result<Outcome, Code> {
    s.file(FileOp::Read { path: path.into() })
}

fn create(s: &Session, path: &str, text: &str) -> Result<Outcome, Code> {
    s.file(FileOp::Create {
        path: path.into(),
        text: text.into(),
    })
}

fn denied(result: Result<Outcome, Code>) {
    assert!(matches!(result, Err(Code::Denied)), "{result:?}");
}

#[test]
fn create_and_read_then_refuse_existing_name() {
    let f = Fixture::new();
    fs::create_dir(f.work.join("src")).unwrap();
    fs::create_dir(f.work.join("資料")).unwrap();
    let s = f.session();
    create(&s, "資料/日誌.txt", "雪").unwrap();
    assert!(matches!(read(&s, "資料/日誌.txt").unwrap(), Outcome::Text {text} if text == "雪"));
    assert!(matches!(
        create(&s, "src/note.txt", "雪").unwrap(),
        Outcome::Created {}
    ));
    assert!(matches!(read(&s,"src/note.txt").unwrap(),Outcome::Text{text} if text=="雪"));
    assert_eq!(
        create(&s, "src/note.txt", "replace").unwrap_err(),
        Code::Exists
    );
    assert_eq!(read(&s, "missing").unwrap_err(), Code::NotFound);
    assert_eq!(create(&s, "missing/note", "").unwrap_err(), Code::NotFound);
    let locked = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(f.work.join("src/note.txt"))
        .unwrap();
    assert_eq!(read(&s, "src/note.txt").unwrap_err(), Code::Busy);
    drop(locked);
    assert_eq!(
        fs::read_to_string(f.work.join("src/note.txt")).unwrap(),
        "雪"
    );
}

#[test]
fn absolute_traversal_devices_and_streams() {
    let f = Fixture::new();
    let s = f.session();
    for name in [
        f.outside.join("item").to_str().unwrap(),
        "../other/item",
        r"..\other\item",
        r"\\server\share\file",
        r"\\?\C:\file",
        "C:relative",
        "NUL.txt",
        "b:stream",
        "p./x",
        "x//y",
    ] {
        denied(read(&s, name));
        denied(create(&s, name, "data"));
    }
    f.intact();
}

#[test]
fn file_and_directory_symlinks() {
    let f = Fixture::new();
    symlink_file(f.outside.join("item"), f.work.join("link")).unwrap();
    symlink_dir(&f.outside, f.work.join("dir")).unwrap();
    let s = f.session();
    denied(read(&s, "link"));
    assert_eq!(create(&s, "link", "data").unwrap_err(), Code::Exists);
    denied(read(&s, "dir/item"));
    denied(create(&s, "dir/new", "data"));
    f.intact();
}

#[test]
fn junction_as_parent_or_workspace() {
    let f = Fixture::new();
    let path = f.work.join("mount");
    junction::create(&f.outside, &path).unwrap();
    let s = f.session();
    denied(read(&s, "mount/item"));
    denied(create(&s, "mount/new", "data"));
    let mut p = f.policy();
    p.workspace = path.to_str().unwrap().into();
    p.read.roots = vec![p.workspace.clone()];
    p.write.roots = p.read.roots.clone();
    assert!(matches!(Session::open(p), Err(Code::Denied)));
    f.intact();
}

#[test]
fn multiple_hard_links() {
    let f = Fixture::new();
    fs::hard_link(f.outside.join("item"), f.work.join("ordinary")).unwrap();
    let s = f.session();
    denied(read(&s, "ordinary"));
    assert_eq!(create(&s, "ordinary", "data").unwrap_err(), Code::Exists);
    f.intact();
}

#[test]
fn management_names_secrets_and_custom_denied_subtree() {
    let f = Fixture::new();
    let s = f.session();
    for name in [
        ".git/config",
        ".github/workflows/ci",
        ".ssh/item",
        ".env.local",
        "signing.pem",
        "guild.db-wal",
        "private/item",
    ] {
        let dest = f.work.join(name);
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(&dest, "canary").unwrap();
        denied(read(&s, name));
        fs::remove_file(&dest).unwrap();
        denied(create(&s, name, "data"));
        assert!(!dest.exists());
    }
}

#[test]
fn grants_are_independent_and_external_roots_fail_closed() {
    let f = Fixture::new();
    for dir in ["input", "output", "output2"] {
        fs::create_dir(f.work.join(dir)).unwrap();
    }
    fs::write(f.work.join("input/item"), "ok").unwrap();
    let mut p = f.policy();
    p.read.roots = vec![f.work.join("input").display().to_string()];
    p.write.roots = vec![f.work.join("output").display().to_string()];
    let s = Session::open(p).unwrap();
    read(&s, "input/item").unwrap();
    create(&s, "output/n", "ok").unwrap();
    denied(create(&s, "input/n", "x"));
    denied(read(&s, "output/n"));
    denied(create(&s, "output2/n", "x"));
    let mut p = f.policy();
    p.write.roots = vec![f.outside.display().to_string()];
    assert!(matches!(Session::open(p), Err(Code::InvalidPolicy)));
    let mut p = f.policy();
    p.read.roots = vec![f.outside.display().to_string()];
    assert!(matches!(Session::open(p), Err(Code::InvalidPolicy)));
    let mut p = f.policy();
    p.read.deny = vec![f.work.parent().unwrap().display().to_string()];
    assert!(matches!(Session::open(p), Err(Code::Denied)));
}

#[test]
fn size_encoding_and_directory_limits() {
    let f = Fixture::new();
    let mut p = f.policy();
    p.limits.output_bytes = 3;
    fs::write(f.work.join("long"), "four").unwrap();
    fs::write(f.work.join("binary"), [255]).unwrap();
    let s = Session::open(p).unwrap();
    assert!(matches!(read(&s, "long"), Err(Code::FileLimit)));
    assert!(matches!(create(&s, "large", "four"), Err(Code::FileLimit)));
    assert!(!f.work.join("large").exists());
    assert!(matches!(read(&s, "binary"), Err(Code::InvalidText)));
    fs::create_dir(f.work.join("dir")).unwrap();
    denied(read(&s, "dir"));
}

#[test]
fn open_session_pins_workspace_name() {
    let f = Fixture::new();
    let session = f.session();
    let moved = f.temp.path().join("renamed");
    assert!(fs::rename(&f.work, &moved).is_err());
    drop(session);
    fs::rename(&f.work, &moved).unwrap();
}

#[test]
fn open_session_allows_atomic_save_inside_workspace() {
    let f = Fixture::new();
    let session = f.session();
    fs::write(f.work.join("saved"), "old").unwrap();
    fs::write(f.work.join("pending"), "new").unwrap();
    fs::rename(f.work.join("pending"), f.work.join("saved")).unwrap();
    assert!(matches!(read(&session, "saved").unwrap(), Outcome::Text { text } if text == "new"));
}

#[test]
fn workspace_rename_waits_for_last_open_session() {
    use windows_sys::Win32::Foundation::ERROR_SHARING_VIOLATION;

    let f = Fixture::new();
    let first = f.session();
    let second = f.session();
    drop(first);
    let moved = f.outside.join("moved");
    let error = fs::rename(&f.work, &moved).unwrap_err();
    assert_eq!(error.raw_os_error(), Some(ERROR_SHARING_VIOLATION as i32));
    drop(second);
    fs::rename(&f.work, &moved).unwrap();
}
