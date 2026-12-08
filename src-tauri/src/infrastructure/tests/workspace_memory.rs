use guild_application::ports::Workspace;
use guild_domain::ids::AgentId;
use std::fs;

use super::TempDir;
use crate::infrastructure::workspace::{FsWorkspace, MAX_MEMORY_BYTES};

#[test]
fn memory_accepts_a_single_link_regular_file_and_rejects_hardlinks() {
    let data = TempDir::new("memory-file-safety");
    let workspace = FsWorkspace::new(&data.0);
    let agent = AgentId::new("a1");
    let work = workspace.run_paths(&agent, "codex").work;
    let memory = work.join("MEMORY.md");
    fs::create_dir_all(&work).unwrap();

    fs::write(&memory, vec![b'a'; MAX_MEMORY_BYTES as usize]).unwrap();
    assert_eq!(workspace.read_memory(&agent).unwrap().len(), MAX_MEMORY_BYTES as usize);

    fs::remove_file(&memory).unwrap();
    let secret = data.0.join("secret.txt");
    fs::write(&secret, "outside secret").unwrap();
    fs::hard_link(&secret, &memory).unwrap();
    assert!(workspace.read_memory(&agent).is_err(), "hardlinks must not cross the workspace boundary");
}

#[test]
fn memory_over_the_limit_reads_only_the_tail_on_a_char_boundary() {
    let data = TempDir::new("memory-tail");
    let workspace = FsWorkspace::new(&data.0);
    let agent = AgentId::new("a1");
    let work = workspace.run_paths(&agent, "codex").work;
    fs::create_dir_all(&work).unwrap();

    // 40 KB 超。上限の境界が3バイト文字の途中に来るまで、末尾に1バイトずつ足す。
    let mut text = String::new();
    let mut line = 0;
    while text.len() < 40 * 1024 {
        text.push_str(&format!("{line:05} 日本語のメモ日本語のメモ — memo\n"));
        line += 1;
    }
    while text.is_char_boundary(text.len() - MAX_MEMORY_BYTES as usize) {
        text.push('z');
    }
    fs::write(work.join("MEMORY.md"), &text).unwrap();

    let read = workspace.read_memory(&agent).unwrap();
    assert!(read.len() <= MAX_MEMORY_BYTES as usize && read.len() > MAX_MEMORY_BYTES as usize - 4);
    assert!(text.ends_with(&read), "the tail must be read verbatim");
    let tail_chars = |s: &str| s.trim().chars().rev().take(4000).collect::<String>();
    assert_eq!(tail_chars(&read), tail_chars(&text), "the prompt tail must match a full read");

    // 上限ちょうどは丸ごと読む（切り捨てなし）。
    fs::write(work.join("MEMORY.md"), &text.as_bytes()[text.len() - MAX_MEMORY_BYTES as usize + 2..]).unwrap();
    assert_eq!(workspace.read_memory(&agent).unwrap().len(), MAX_MEMORY_BYTES as usize - 2);
}

#[cfg(windows)]
#[test]
fn memory_rejects_junctioned_workspace_or_linked_memory_on_windows() {
    use std::process::{Command, Stdio};

    let data = TempDir::new("memory-junction");
    let workspace = FsWorkspace::new(&data.0);
    let agent = AgentId::new("a1");
    let work = workspace.run_paths(&agent, "codex").work;
    fs::create_dir_all(work.parent().unwrap()).unwrap();
    let outside = data.0.join("outside-work");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("MEMORY.md"), "outside secret").unwrap();

    // ジャンクションは管理者権限なしで作れる。
    let status = Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&work)
        .arg(&outside)
        .stdout(Stdio::null())
        .status()
        .unwrap();
    assert!(status.success(), "mklink /J must succeed");
    assert!(workspace.read_memory(&agent).is_err(), "a junctioned workspace must not be trusted");
    fs::remove_dir(&work).unwrap();
    assert!(outside.join("MEMORY.md").exists(), "removing the junction must keep its target");

    // ファイルのシンボリックリンクは、作れない環境（開発者モードなし）では確かめない。
    fs::create_dir_all(&work).unwrap();
    if std::os::windows::fs::symlink_file(outside.join("MEMORY.md"), work.join("MEMORY.md")).is_ok() {
        assert!(workspace.read_memory(&agent).is_err(), "a MEMORY.md symlink must not be followed");
    }
}

#[cfg(unix)]
#[test]
fn memory_rejects_file_and_workspace_aliases_and_special_files() {
    use std::os::unix::fs::symlink;
    use std::os::unix::net::UnixListener;

    let data = TempDir::new("memory-alias-safety");
    let workspace = FsWorkspace::new(&data.0);
    let agent = AgentId::new("a1");
    let work = workspace.run_paths(&agent, "codex").work;
    let memory = work.join("MEMORY.md");
    fs::create_dir_all(&work).unwrap();
    let secret = data.0.join("secret.txt");
    fs::write(&secret, "outside secret").unwrap();

    symlink(&secret, &memory).unwrap();
    assert!(workspace.read_memory(&agent).is_err(), "a MEMORY.md symlink must not be followed");
    fs::remove_file(&memory).unwrap();

    // A long TMPDIR can exceed sockaddr_un.sun_path. Exercise the same special-file
    // gate with a named pipe in that case. The production reader uses O_NONBLOCK.
    let socket = match UnixListener::bind(&memory) {
        Ok(listener) => Some(listener),
        Err(e) if e.kind() == std::io::ErrorKind::InvalidInput => {
            nix::unistd::mkfifo(&memory, nix::sys::stat::Mode::S_IRUSR).unwrap();
            None
        }
        Err(e) => panic!("Unix socket fixture: {e}"),
    };
    assert!(workspace.read_memory(&agent).is_err(), "special files must not be read");
    drop(socket);
    fs::remove_file(&memory).unwrap();

    fs::remove_dir_all(&work).unwrap();
    let aliased_work = data.0.join("outside-work");
    fs::create_dir_all(&aliased_work).unwrap();
    fs::write(aliased_work.join("MEMORY.md"), "outside secret").unwrap();
    symlink(&aliased_work, &work).unwrap();
    assert!(workspace.read_memory(&agent).is_err(), "a linked workspace directory must not be trusted");
}
