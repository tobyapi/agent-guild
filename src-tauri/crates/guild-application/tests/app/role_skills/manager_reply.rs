use super::request_for;
use crate::support::runtime::ready_backend;
use crate::support::{input, TestApp};
use guild_domain::agent::{find_role_card, templates};
use guild_domain::skill::LibraryAddMode;

/// マネージャーの役割カードの本文（段2 で prompt/manager_reply.md から移した）
fn guidance() -> &'static str {
    find_role_card("role-manager").map_or("", |card| card.body.as_str())
}

#[tokio::test]
async fn only_managers_get_reply_guidance_once_on_every_backend_with_or_without_skills() {
    for backend in ["claude", "codex", "grok", "muse", "ollama", "deepseek", "gemini"] {
        for template in templates() {
            let app = TestApp::new();
            *app.runtime.backends.lock() = vec![ready_backend(backend)];
            // マネージャーとして作った人（内蔵スキルも持つ）を、このチャンネルだけその役割にする
            let is_manager = template.id == "manager";
            let mut manager = input("manager", "担当");
            manager.backend = backend.into();
            manager.can_delegate = !is_manager;
            let agent = app.services.agents.create(manager).unwrap();
            let channel = app.channel("相談", &[&agent]);
            let role = format!("role-{}", template.id);
            let channel = app.services.channels.set_role(&channel.id, &agent.id, Some(&role)).unwrap();
            for linked in [true, false] {
                if !linked {
                    for skill in app.services.skills.list(&agent.id).unwrap() {
                        app.services.skills.delete(&skill.id).unwrap();
                    }
                }
                for tools in [true, false] {
                    let mut info = ready_backend(backend);
                    if !tools {
                        info.capabilities = Default::default();
                    }
                    *app.runtime.backends.lock() = vec![info];
                    let request = request_for(&app, &agent, &channel).await;
                    assert_eq!(request.backend, backend);
                    for name in ["eli5", "universal-manager"] {
                        assert_eq!(request.skills.iter().any(|s| s.name == name), linked && tools);
                    }
                    assert_eq!(
                        request.system_prompt.matches(guidance().trim_end()).count(),
                        usize::from(is_manager),
                        "role={} backend={backend} linked={linked} tools={tools}",
                        template.id,
                    );
                }
            }
        }
    }
}

#[tokio::test]
async fn worker_changed_to_manager_gets_reply_guidance_once() {
    let app = TestApp::new();
    let worker = app.services.agents.create(input("worker", "担当")).unwrap();
    let channel = app.channel("相談", &[&worker]);
    let before = request_for(&app, &worker, &channel).await;
    assert_eq!(before.system_prompt.matches(guidance().trim_end()).count(), 0);

    let manager = app.services.agents.update(&worker.id, input("manager", &worker.name)).unwrap();
    // 役割はチャンネルごと（違うタグで保存しても、このチャンネルの役割は変わらない）
    assert_eq!(request_for(&app, &manager, &channel).await.system_prompt.matches(guidance().trim_end()).count(), 0);
    let channel = app.services.channels.set_role(&channel.id, &manager.id, Some("role-manager")).unwrap();
    let after = request_for(&app, &manager, &channel).await;
    assert_eq!(after.system_prompt.matches(guidance().trim_end()).count(), 1);
}

#[tokio::test]
async fn manager_with_english_first_tag_gets_reply_guidance_once() {
    let app = TestApp::new();
    let mut manager_input = input("manager", "進行役");
    manager_input.tags = vec!["Manager".into()];
    let manager = app.services.agents.create(manager_input).unwrap();
    assert_eq!(manager.tags, ["Manager"]);
    let channel = app.channel("相談", &[&manager]);
    let request = request_for(&app, &manager, &channel).await;
    assert_eq!(request.system_prompt.matches(guidance().trim_end()).count(), 1);
}

#[tokio::test]
async fn existing_manager_with_only_pre_eli5_links_gets_reply_guidance_after_restart() {
    let old = TestApp::new();
    let manager = old.agent("manager", "進行役");
    for name in ["universal-manager", "reflection"] {
        old.services.skills.add_builtin(&manager.id, name, LibraryAddMode::Link).unwrap();
    }
    let channel = old.channel("相談", &[&manager]);
    let app = old.restart();
    let request = request_for(&app, &manager, &channel).await;
    let mut names: Vec<_> = request.skills.iter().map(|s| s.name.as_str()).collect();
    names.sort_unstable();
    assert_eq!(names, ["reflection", "universal-manager"]);
    assert_eq!(request.system_prompt.matches(guidance().trim_end()).count(), 1);
    assert!(request.skills.iter().all(|s| !s.body.contains("## ユーザーへの話し方")));
}

#[tokio::test]
async fn manager_without_file_tools_receives_guidance_and_only_permitted_memory() {
    let app = TestApp::new();
    let manager = app.agent("manager", "進行役");
    let channel = app.channel("相談", &[&manager]);
    app.runtime.backends.lock()[0].capabilities = Default::default();
    let earlier = "【ユーザーへの話し方】以前の希望：毎回ログを添える";
    let latest = "【ユーザーへの話し方】新しい希望：通常は要点だけ";
    *app.workspace.memory.lock() = format!("{earlier}\n{}\n{latest}", "あ".repeat(4000));
    let request = request_for(&app, &manager, &channel).await;
    assert!(request.skills.is_empty());
    assert_eq!(request.system_prompt.matches(guidance().trim_end()).count(), 1);
    assert!(!request.system_prompt.contains(earlier));
    assert_eq!(request.system_prompt.contains(latest), !cfg!(target_os = "macos"));
    assert_eq!(
        app.workspace.memory_reads.load(std::sync::atomic::Ordering::Relaxed),
        usize::from(!cfg!(target_os = "macos"))
    );
}
