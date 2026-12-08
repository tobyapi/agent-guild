//! 旧チャンネルでも作業場所・メモ・権限はエージェント共通。
use crate::support::runtime::reply;
use crate::support::{input, TestApp};
use guild_domain::agent::Permissions;

#[tokio::test]
async fn channels_use_shared_workspace_and_memory_without_narrowing_role_permissions() {
    let app = TestApp::new();
    let agent = app.agent("worker", "ハル");
    let channel = app.channel("作業", &[&agent]);
    *app.workspace.memory.lock() = "SHARED_MEMORY".to_owned();
    app.runtime.script(agent.id.as_str(), reply("done"));
    app.services.conversation.send_human_message(&channel.id, "@ハル TASK", &[]).unwrap();
    app.settle().await;
    let requests = app.runtime.requests_for(agent.id.as_str());
    assert_eq!(requests.len(), 1);
    let request = &requests[0];
    let root = std::path::PathBuf::from("/ws").join(agent.id.as_str());
    assert_eq!(request.workspace, root.join("work"));
    assert_eq!(request.state_dir, root.join("state").join(&agent.backend));
    assert!(request.system_prompt.contains("SHARED_MEMORY"));
    assert_eq!(request.permissions, agent.behavior().permissions);
    assert!(request.prompt.contains("TASK"));
}

#[tokio::test]
async fn turning_off_file_reading_applies_to_memory_on_the_next_message() {
    let app = TestApp::new();
    let agent = app.agent("worker", "ハル");
    let channel = app.channel("作業", &[&agent]);
    *app.workspace.memory.lock() = "FIRST_MEMORY".into();
    app.runtime.script(agent.id.as_str(), reply("了解"));
    app.services.conversation.send_human_message(&channel.id, "@ハル FIRST_MESSAGE", &[]).unwrap();
    app.settle().await;

    let mut settings = input("worker", "ハル");
    let write_only = Permissions { write_files: true, ..Permissions::default() };
    settings.permissions = Some(write_only);
    app.services.agents.update(&agent.id, settings).unwrap();
    *app.workspace.memory.lock() = "NEXT_MEMORY".into();
    app.runtime.script(agent.id.as_str(), reply("了解"));
    app.services.conversation.send_human_message(&channel.id, "@ハル NEXT_MESSAGE", &[]).unwrap();
    app.settle().await;

    let requests = app.runtime.requests_for(agent.id.as_str());
    assert_eq!(requests.len(), 2);
    assert!(requests[0].system_prompt.contains("FIRST_MEMORY"));
    assert_eq!(requests[1].permissions, write_only);
    assert_eq!(requests[1].system_prompt.contains("MEMORY.md に追記してください"), !cfg!(target_os = "macos"));
    assert!(requests[1].prompt.contains("FIRST_MESSAGE"));
    assert!(requests[1].prompt.contains("NEXT_MESSAGE"));
    assert_eq!(requests[1].system_prompt.contains("NEXT_MEMORY"), !cfg!(target_os = "macos"));
    assert_eq!(
        app.workspace.memory_reads.load(std::sync::atomic::Ordering::Relaxed),
        if cfg!(target_os = "macos") { 1 } else { 2 }
    );
}

#[tokio::test]
async fn legacy_history_cutoff_stays_in_effect() {
    let app = TestApp::new();
    let agent = app.agent("worker", "ハル");
    let channel = app.channel("作業", &[&agent]);
    app.services.conversation.send_human_message(&channel.id, "OLD_PRIVATE_TASK", &[]).unwrap();
    app.settle().await;
    let old_seq = app.store.messages.lock().last().unwrap().seq;
    {
        let mut channels = app.store.channels.lock();
        let stored = channels.iter_mut().find(|c| c.id == channel.id).unwrap();
        stored.history_after_seq = old_seq;
        stored.guard_old_roots = true;
    }
    app.runtime.script(agent.id.as_str(), reply("done"));
    app.services.conversation.send_human_message(&channel.id, "@ハル NEW_TASK", &[]).unwrap();
    app.settle().await;
    let requests = app.runtime.requests_for(agent.id.as_str());
    let request = requests.last().unwrap();
    assert!(request.prompt.contains("NEW_TASK"));
    assert!(!request.prompt.contains("OLD_PRIVATE_TASK"));
}
