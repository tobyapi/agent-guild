//! ランナーの起動方法と、macOS 向けの PATH の組み立て。

use std::fs;
use std::path::Path;

use guild_domain::locale::Language;
use runner_client::Launch;

use super::launch::{development_node, runner_config, BUNDLED_DIR};
use super::user_path::{merge_paths, parse_marked};
use crate::infrastructure::plain_path::plain_path;
use crate::infrastructure::tests::TempDir;

#[test]
fn provider_failure_messages_reach_the_conversation_unchanged() {
    use guild_application::ports::RuntimeError;
    use runner_client::{ErrorCode, RunnerError};
    for (code, message) in [
        (ErrorCode::ResponseTruncated, "API応答がトークン上限で打ち切られました。"),
        (ErrorCode::ResponseBlocked, "API応答が提供元のポリシーによりブロックされました。"),
        (ErrorCode::InvalidResponse, "API応答が不正です。"),
    ] {
        let failure = super::failure::error(RunnerError::Backend { code, message: message.to_owned() });
        assert!(matches!(failure, RuntimeError::Failed(actual) if actual == message));
    }
}

#[test]
fn the_bundled_runner_is_used_when_the_resources_have_it() {
    let resources = TempDir::new("resources");
    let script = resources.0.join(BUNDLED_DIR).join("agent-runner").join("src").join("main.js");
    fs::create_dir_all(script.parent().unwrap()).unwrap();
    fs::write(&script, "").unwrap();
    let config = runner_config(Some(&resources.0), Language::En);
    let node = std::env::current_exe().unwrap().with_file_name(format!("guild-node{}", std::env::consts::EXE_SUFFIX));
    assert!(matches!(&config.launch, Launch::Node { script: used, node: executable }
        if used == &script && executable == &plain_path(&node)));
    assert_eq!(config.cwd, Some(resources.0.join(BUNDLED_DIR)));
    assert_eq!(config.language, "en", "最初の言語を渡す");
}

#[test]
fn verbatim_windows_paths_become_plain_for_node() {
    assert_eq!(plain_path(Path::new(r"\\?\C:\Apps\agent-guild\runner")), Path::new(r"C:\Apps\agent-guild\runner"));
    assert_eq!(plain_path(Path::new(r"\\?\UNC\server\share\runner")), Path::new(r"\\server\share\runner"));
    assert_eq!(plain_path(Path::new(r"C:\Apps\runner")), Path::new(r"C:\Apps\runner"));
    assert_eq!(plain_path(Path::new("/Applications/agent-guild.app")), Path::new("/Applications/agent-guild.app"));
}

#[test]
fn without_the_bundled_runner_the_development_script_is_used() {
    let resources = TempDir::new("no-runner");
    let development = Path::new("agent-runner").join("src").join("main.ts");
    for config in [runner_config(Some(&resources.0), Language::Ja), runner_config(None, Language::Ja)] {
        assert!(matches!(&config.launch, Launch::Node { script, .. } if script.ends_with(&development)));
    }
}

#[test]
fn development_node_prefers_the_absolute_override_then_the_staged_node_then_path() {
    let root = TempDir::new("development-node");
    let staged = root.0.join("src-tauri").join("bundled-node").join(format!(
        "guild-node-{}{}",
        env!("GUILD_BUILD_TARGET"),
        std::env::consts::EXE_SUFFIX
    ));
    assert_eq!(development_node(&root.0, None).unwrap(), Path::new("node"));

    fs::create_dir_all(staged.parent().unwrap()).unwrap();
    write_executable(&staged);
    assert_eq!(development_node(&root.0, None).unwrap(), plain_path(&staged));

    let explicit = root.0.join(format!("custom-node{}", std::env::consts::EXE_SUFFIX));
    write_executable(&explicit);
    assert_eq!(development_node(&root.0, Some(&explicit)).unwrap(), plain_path(&explicit));

    let missing = root.0.join("missing-node");
    let message = development_node(&root.0, Some(&missing)).unwrap_err();
    assert!(message.contains("GUILD_NODE") && message.contains("missing-node"));
}

#[test]
fn development_node_rejects_relative_paths_and_directories() {
    let root = TempDir::new("invalid-development-node");
    let message = development_node(&root.0, Some(Path::new("node"))).unwrap_err();
    assert!(message.contains("GUILD_NODE") && message.contains("絶対パス"));

    let message = development_node(&root.0, Some(&root.0)).unwrap_err();
    assert!(message.contains("GUILD_NODE") && message.contains("実行ファイル"));
}

#[cfg(unix)]
#[test]
fn development_node_rejects_a_node_without_execute_permission() {
    use std::os::unix::fs::PermissionsExt;
    let root = TempDir::new("non-executable-node");
    let node = root.0.join("node");
    fs::write(&node, "").unwrap();
    fs::set_permissions(&node, fs::Permissions::from_mode(0o644)).unwrap();
    let message = development_node(&root.0, Some(&node)).unwrap_err();
    assert!(message.contains("GUILD_NODE") && message.contains("実行権限"));
}

fn write_executable(path: &Path) {
    fs::write(path, "").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    }
}

#[test]
fn the_login_shell_path_is_read_after_the_marker_and_common_dirs_are_added() {
    let output = "ようこそ\n__GUILD_PATH__/opt/homebrew/bin:/usr/bin\n";
    assert_eq!(parse_marked(output), Some("/opt/homebrew/bin:/usr/bin".to_owned()));
    assert_eq!(parse_marked("印のない出力"), None);
    assert_eq!(parse_marked("__GUILD_PATH__  "), None);
    let extra = ["/usr/bin".to_owned(), "/Users/me/.local/bin".to_owned()];
    assert_eq!(
        merge_paths("/opt/homebrew/bin::/usr/bin", &extra, ':'),
        "/opt/homebrew/bin:/usr/bin:/Users/me/.local/bin"
    );
}
