use guild_application::ports::Workspace;
use guild_domain::ids::AgentId;
use std::fs;

use super::TempDir;
use crate::infrastructure::workspace::{FsWorkspace, MAX_MEMORY_BYTES};

#[test]
fn memory_accepts_a_single_link_regular_file_and_rejects_hardlinks_or_oversized_files() {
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

    fs::remove_file(&memory).unwrap();
    let large = fs::File::create(&memory).unwrap();
    large.set_len(MAX_MEMORY_BYTES + 1).unwrap();
    assert!(workspace.read_memory(&agent).is_err(), "oversized memory must be rejected before prompt creation");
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

    let socket = UnixListener::bind(&memory).unwrap();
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
