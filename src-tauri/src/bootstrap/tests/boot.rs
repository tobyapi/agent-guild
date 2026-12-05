//! データフォルダを開く手順（design.md §11 の 2〜5）と復旧モードの理由。

use std::fs;
use std::path::PathBuf;

use guild_domain::boot::BootReason;
use guild_domain::storage::StorageSource;

use super::TempDir;
use crate::bootstrap::boot::open;
use crate::bootstrap::paths::AppPaths;
use crate::infrastructure::data_dir::{read_marker, MarkerState};
#[cfg(unix)]
use crate::infrastructure::plain_path::plain_path;

fn paths(data_dir: PathBuf, source: StorageSource) -> AppPaths {
    AppPaths { config_dir: data_dir.clone(), default_data_dir: data_dir.clone(), data_dir, source, resource_dir: None }
}

fn reason(paths: &AppPaths) -> Option<BootReason> {
    open(paths).err().map(|status| status.reason)
}

#[test]
fn the_default_folder_is_created_and_marked() {
    let root = TempDir::new("default");
    let data = root.0.join("guild");
    let opened = open(&paths(data.clone(), StorageSource::Default)).unwrap();
    assert_eq!(read_marker(&data), MarkerState::Valid { persona_presets_refreshed: true });
    assert!(data.join("guild.db").exists() && data.join(".lock").exists());
    drop(opened);
    assert!(open(&paths(data, StorageSource::Default)).is_ok(), "2回目も開ける");
}

#[test]
fn a_configured_folder_that_is_gone_means_missing() {
    let root = TempDir::new("missing");
    let gone = root.0.join("unplugged-drive");
    assert_eq!(reason(&paths(gone.clone(), StorageSource::Settings)), Some(BootReason::Missing));
    assert_eq!(reason(&paths(gone.clone(), StorageSource::Env)), Some(BootReason::Missing));
    assert!(!gone.exists(), "指定された場所は勝手に作らない");
}

#[test]
fn folders_of_other_apps_are_left_alone() {
    let root = TempDir::new("foreign");
    fs::write(root.0.join("report.docx"), "大事な書類").unwrap();
    assert_eq!(reason(&paths(root.0.clone(), StorageSource::Settings)), Some(BootReason::Foreign));
    assert!(!root.0.join("guild-data.json").exists() && !root.0.join("guild.db").exists());

    let other = TempDir::new("other-app");
    fs::write(other.0.join("guild-data.json"), r#"{ "app": "other", "layoutVersion": 1 }"#).unwrap();
    assert_eq!(reason(&paths(other.0.clone(), StorageSource::Settings)), Some(BootReason::Foreign));
}

#[test]
fn a_locked_folder_and_a_marked_folder_with_a_missing_database_stop_startup() {
    let root = TempDir::new("lock-or-missing");
    let location = paths(root.0.clone(), StorageSource::Env);
    let first = open(&location).unwrap();
    let marker = fs::read(root.0.join("guild-data.json")).unwrap();
    let bytes = fs::read(root.0.join("guild.db")).unwrap();
    assert_eq!(reason(&location), Some(BootReason::Locked));
    assert_eq!(fs::read(root.0.join("guild.db")).unwrap(), bytes);
    assert!(!root.0.join("backups").exists());
    drop(first);
    fs::remove_file(root.0.join("guild.db")).unwrap();
    assert_eq!(reason(&location), Some(BootReason::Missing));
    assert!(!root.0.join("guild.db").exists());
    assert_eq!(fs::read(root.0.join("guild-data.json")).unwrap(), marker);
}

#[test]
fn newer_or_broken_data_is_not_touched() {
    let newer = TempDir::new("newer");
    fs::write(newer.0.join("guild-data.json"), r#"{ "app": "agent-guild", "layoutVersion": 2 }"#).unwrap();
    assert_eq!(reason(&paths(newer.0.clone(), StorageSource::Settings)), Some(BootReason::NewerVersion));

    let broken = TempDir::new("broken");
    let data = broken.0.clone();
    drop(open(&paths(data.clone(), StorageSource::Settings)).unwrap());
    fs::write(data.join("guild.db"), "壊れたデータ".repeat(200)).unwrap();
    let _ = fs::remove_file(data.join("guild.db-wal"));
    let _ = fs::remove_file(data.join("guild.db-shm"));
    assert_eq!(reason(&paths(data, StorageSource::Settings)), Some(BootReason::Corrupt));
}

#[cfg(unix)]
#[test]
fn startup_pins_the_data_root_and_rejects_linked_workspaces() {
    use std::os::unix::fs::symlink;

    let root = TempDir::new("canonical-data");
    let data = root.0.join("real");
    fs::create_dir(&data).unwrap();
    let alias = root.0.join("alias");
    symlink(&data, &alias).unwrap();
    let opened = open(&paths(alias, StorageSource::Settings)).unwrap();
    assert_eq!(opened.data_dir, plain_path(&fs::canonicalize(&data).unwrap()));
    drop(opened);

    let outside = root.0.join("outside");
    fs::create_dir(&outside).unwrap();
    fs::create_dir_all(data.join("agents/a1")).unwrap();
    symlink(&outside, data.join("agents/a1/work")).unwrap();
    assert_eq!(reason(&paths(data, StorageSource::Settings)), Some(BootReason::Corrupt));
}

#[test]
fn an_existing_data_folder_refreshes_presets_only_on_first_startup() {
    use std::sync::Arc;

    use guild_application::ports::AgentRepository;

    use crate::bootstrap::seed::run_once;
    use crate::infrastructure::clock::SystemClock;
    use crate::infrastructure::data_dir::write_marker;
    use crate::infrastructure::ids::UuidGenerator;
    use crate::infrastructure::sqlite::{Database, SqliteAgentRepository, SqliteGuildStateRepository};

    const OLD_TONE: &str = "正確で丁寧なビジネス敬語。結論を先に述べ、要点は箇条書きで整理する。";
    const NEW_TONE: &str = "「申し上げます」「いたします」などを使う、改まったビジネス敬語。";

    let root = TempDir::new("persona-refresh-boot");
    write_marker(&root.0).unwrap();
    let db = Arc::new(Database::open(&root.0.join("guild.db")).unwrap());
    run_once(&SqliteGuildStateRepository::new(db.clone()), &UuidGenerator, &SystemClock::new()).unwrap();
    let repo = SqliteAgentRepository::new(db);
    let mut agent = repo.list().unwrap().remove(0);
    agent.tone = OLD_TONE.to_owned();
    repo.update(&agent).unwrap();
    drop(repo);

    let app_paths = paths(root.0.clone(), StorageSource::Settings);
    let opened = open(&app_paths).unwrap();
    let repo = SqliteAgentRepository::new(Arc::new(opened.database));
    let mut refreshed = repo.get(&agent.id).unwrap().unwrap();
    agent.tone = NEW_TONE.to_owned();
    agent.voice.styles.push("iwkf".into());
    assert_eq!(refreshed, agent);
    assert_eq!(read_marker(&root.0), MarkerState::Valid { persona_presets_refreshed: true });

    refreshed.tone = OLD_TONE.to_owned();
    refreshed.voice.styles.clear();
    repo.update(&refreshed).unwrap();
    drop((repo, opened.lock));
    let reopened = open(&app_paths).unwrap();
    let repo = SqliteAgentRepository::new(Arc::new(reopened.database));
    assert_eq!(repo.get(&agent.id).unwrap().unwrap(), refreshed);
}
