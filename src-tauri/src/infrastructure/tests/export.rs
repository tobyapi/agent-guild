//! 今のデータの書き出し（保存先の変更の copy）。

use std::fs;
use std::sync::Arc;

use guild_application::ports::FolderState;
use guild_application::ports::{DataExporter, Folders};
use guild_application::AppError;

use super::TempDir;
use crate::infrastructure::data_dir::{read_marker, MarkerState};
use crate::infrastructure::export::DataExport;
use crate::infrastructure::folders::FsFolders;
use crate::infrastructure::sqlite::Database;

fn current_data(dir: &TempDir) -> Arc<Database> {
    let work = dir.0.join("agents").join("a1").join("work");
    fs::create_dir_all(&work).unwrap();
    fs::write(work.join("MEMORY.md"), "人間はコーヒー派").unwrap();
    Arc::new(Database::open(&dir.0.join("guild.db")).unwrap())
}

fn assert_unsafe_export_is_rejected(exporter: &DataExport, target: &TempDir) {
    assert!(matches!(exporter.export_to(&target.0), Err(AppError::Storage(_))));
    for leftover in [
        "guild.db.tmp",
        "guild.db",
        "guild-data.json",
        "agents.tmp",
        "agents",
        "attachments.tmp",
        "attachments",
        "frames.tmp",
        "frames",
        "backgrounds.tmp",
        "backgrounds",
    ] {
        assert!(!target.0.join(leftover).exists(), "unsafe export published {leftover}");
    }
}

#[test]
fn copies_the_database_workspaces_and_marker() {
    let source = TempDir::new("source");
    let exporter = DataExport::new(current_data(&source), source.0.clone());
    fs::create_dir_all(source.0.join("backgrounds")).unwrap();
    fs::write(source.0.join("backgrounds/image.png"), b"background pixels").unwrap();
    let target = TempDir::new("target");
    exporter.export_to(&target.0).unwrap();
    assert_eq!(fs::read(target.0.join("backgrounds/image.png")).unwrap(), b"background pixels");
    assert!(!target.0.join("backgrounds.tmp").exists());

    assert!(target.0.join("guild.db").exists());
    assert!(!target.0.join("guild.db.tmp").exists() && !target.0.join("agents.tmp").exists());
    let memory = fs::read_to_string(target.0.join("agents").join("a1").join("work").join("MEMORY.md")).unwrap();
    assert_eq!(memory, "人間はコーヒー派");
    assert_eq!(read_marker(&target.0), MarkerState::Valid);
    let folders = FsFolders::new(source.0.clone(), source.0.clone());
    assert_eq!(folders.inspect(&target.0).unwrap().state, FolderState::Guild, "そのまま開けるデータになる");
    assert!(source.0.join("agents").exists(), "元のデータは消さない");
}

#[test]
fn a_failed_export_removes_what_it_made() {
    let source = TempDir::new("source");
    let exporter = DataExport::new(current_data(&source), source.0.clone());
    let target = TempDir::new("target");
    // DB と agents/ を書き出したあと、guild-data.json を書くところで失敗させる（同じ名前のフォルダで塞ぐ）
    fs::create_dir_all(target.0.join("guild-data.json")).unwrap();

    let result = exporter.export_to(&target.0);

    assert!(matches!(result, Err(AppError::Storage(_))));
    for leftover in ["guild.db.tmp", "agents.tmp", "agents", "guild.db", "backgrounds", "backgrounds.tmp"] {
        assert!(!target.0.join(leftover).exists(), "{leftover} が残っている");
    }
}

#[test]
fn exports_legacy_data_without_backgrounds() {
    let source = TempDir::new("legacy-backgrounds");
    let exporter = DataExport::new(current_data(&source), source.0.clone());
    let target = TempDir::new("legacy-target");
    exporter.export_to(&target.0).unwrap();
    assert!(!target.0.join("backgrounds").exists());
    assert_eq!(read_marker(&target.0), MarkerState::Valid);
}

#[test]
fn rejects_hardlinked_files_without_publishing_partial_data() {
    let source = TempDir::new("hardlink-source");
    let exporter = DataExport::new(current_data(&source), source.0.clone());
    let outside = TempDir::new("hardlink-outside");
    let secret = outside.0.join("secret.txt");
    fs::write(&secret, "outside secret").unwrap();
    fs::hard_link(&secret, source.0.join("agents/a1/work/linked-secret.txt")).unwrap();
    let target = TempDir::new("hardlink-target");

    assert_unsafe_export_is_rejected(&exporter, &target);
    assert_eq!(fs::read_to_string(secret).unwrap(), "outside secret");
}

#[cfg(unix)]
#[test]
fn rejects_unix_file_and_directory_links_without_copying_their_targets() {
    use std::os::unix::fs::symlink;

    let file_source = TempDir::new("file-link-source");
    let file_exporter = DataExport::new(current_data(&file_source), file_source.0.clone());
    let file_outside = TempDir::new("file-link-outside");
    let secret = file_outside.0.join("secret.txt");
    fs::write(&secret, "outside file secret").unwrap();
    symlink(&secret, file_source.0.join("agents/a1/work/linked-secret.txt")).unwrap();
    let file_target = TempDir::new("file-link-target");
    assert_unsafe_export_is_rejected(&file_exporter, &file_target);

    let directory_source = TempDir::new("directory-link-source");
    let directory_exporter = DataExport::new(current_data(&directory_source), directory_source.0.clone());
    let directory_outside = TempDir::new("directory-link-outside");
    fs::write(directory_outside.0.join("secret.txt"), "outside directory secret").unwrap();
    let work = directory_source.0.join("agents/a1/work");
    fs::remove_dir_all(&work).unwrap();
    symlink(&directory_outside.0, &work).unwrap();
    let directory_target = TempDir::new("directory-link-target");
    assert_unsafe_export_is_rejected(&directory_exporter, &directory_target);

    assert_eq!(fs::read_to_string(secret).unwrap(), "outside file secret");
    assert_eq!(
        fs::read_to_string(directory_outside.0.join("secret.txt")).unwrap(),
        "outside directory secret"
    );
}

#[cfg(unix)]
#[test]
fn rejects_special_files_without_publishing_partial_data() {
    use std::os::unix::net::UnixListener;

    let source = TempDir::new("special-file-source");
    let exporter = DataExport::new(current_data(&source), source.0.clone());
    let socket_path = source.0.join("agents/a1/work/agent.sock");
    let socket = UnixListener::bind(&socket_path).unwrap();
    let target = TempDir::new("special-file-target");

    assert_unsafe_export_is_rejected(&exporter, &target);
    assert!(socket_path.exists(), "rejecting an export must not remove the source socket");
    drop(socket);
}

#[cfg(windows)]
#[test]
fn rejects_windows_junctions_without_copying_their_targets() {
    use std::process::{Command, Stdio};

    let source = TempDir::new("junction-source");
    let exporter = DataExport::new(current_data(&source), source.0.clone());
    let outside = TempDir::new("junction-outside");
    fs::write(outside.0.join("secret.txt"), "outside junction secret").unwrap();
    let work = source.0.join("agents/a1/work");
    fs::remove_dir_all(&work).unwrap();
    let status = Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&work)
        .arg(&outside.0)
        .stdout(Stdio::null())
        .status()
        .unwrap();
    assert!(status.success(), "mklink /J must succeed");
    let target = TempDir::new("junction-target");

    assert_unsafe_export_is_rejected(&exporter, &target);
    assert_eq!(fs::read_to_string(outside.0.join("secret.txt")).unwrap(), "outside junction secret");
}
