use super::*;

#[tokio::test]
async fn memo_exception_matches_the_existing_prompt_and_read_gate() {
    use guild_application::ports::AgentRepository;
    let h = Host::new();
    let agents = SqliteAgentRepository::new(h.db.clone());
    let mut agent = h.manager.clone();
    agent.permissions.write_files = false;
    agent.permissions.read_files = false;
    agents.update(&agent).unwrap();
    h.send(&h.room, "例外を確認", reply(&with_ops("確認したよ。", ADD))).await;
    let writable = !cfg!(target_os = "macos");
    assert_eq!(h.prompt().contains("MEMORY.md だけは例外"), writable);
    assert_eq!(!h.recall(&h.room, "読書記録").core.is_empty(), writable);
    assert_eq!(h.work().join("MEMORY.generated.md").exists(), writable);
    agent.permissions.write_files = true;
    agent.permissions.read_files = true;
    agents.update(&agent).unwrap();
    let pin = crate::scenario::add("global", "core", 5, "読取制限を試す");
    h.send(&h.room, "追加", reply(&with_ops("追加しました。", &serde_json::json!([pin]).to_string()))).await;
    assert!(h.recall(&h.room, "").core.contains("読取制限を試す"));
    agent.permissions.read_files = false;
    agents.update(&agent).unwrap();
    h.send(&h.room, "別の話", reply("了解。")).await;
    assert_eq!(h.prompt().contains("読取制限を試す"), !cfg!(target_os = "macos"));
}

#[tokio::test]
async fn permissions_are_required_at_both_start_and_publish() {
    for before in [false, true] {
        let h = Host::new();
        let gate = Arc::new(tokio::sync::Notify::new());
        h.app.runtime.backends.lock()[0].capabilities.write_files = before;
        let script = Script::Gate(gate.clone(), with_ops("答え", ADD));
        h.app.runtime.script(h.manager.id.as_str(), script);
        h.app.services.conversation.send_human_message(&h.room.id, "切り替え", &[]).unwrap();
        tokio::time::timeout(std::time::Duration::from_secs(10), async {
            while h.app.runtime.requests_for(h.manager.id.as_str()).is_empty() {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        h.app.runtime.backends.lock()[0].capabilities.write_files = !before;
        gate.notify_one();
        h.app.settle().await;
        assert_eq!(h.recall(&h.room, "読書記録"), Recall::default());
        assert!(h.list().iter().any(|m| m.content.contains("無視")));
    }
}

#[tokio::test]
async fn failed_export_leaves_reply_and_committed_memory_intact() {
    let h = Host::new();
    fs::create_dir(h.work().join("MEMORY.generated.md")).unwrap();
    h.send(&h.room, "更新", reply(&with_ops("保存しました。", ADD))).await;
    assert!(h.recall(&h.room, "読書記録").episodes.contains("箇条書き"));
    assert!(h.list().iter().any(|m| m.content == "保存しました。"));
    assert!(h.list().iter().any(|m| m.content.contains("MEMORY.generated.md")));
}

#[tokio::test]
async fn failed_replacement_restores_existing_rows_index_and_mirror() {
    let h = Host::new();
    let generated = h.work().join("MEMORY.generated.md");
    h.send(&h.room, "記録", reply(&with_ops("記録したよ。", ADD))).await;
    let prior = fs::read(&generated).unwrap();
    let bad = r#"[{"op":"SUPERSEDE","id":1,"body":"読書記録は表形式にする。"},{"op":"FORGET","id":2},{"op":"FORGET","id":1}]"#;
    h.send(&h.room, "競合", reply(&with_ops("本文は確定する。", bad))).await;
    assert!(h.list().iter().any(|m| m.content == "本文は確定する。"));
    assert!(h.recall(&h.room, "箇条書").episodes.contains("箇条書き"));
    assert!(h.recall(&h.room, "表形式").episodes.is_empty());
    assert!(h.recall(&h.room, "").core.contains("さん付け"));
    assert_eq!(fs::read(&generated).unwrap(), prior);
    let path = h.root.join("audit.db");
    h.db.export_to(&path).unwrap();
    let copy = rusqlite::Connection::open(&path).unwrap();
    let count = |s: &str| {
        copy.query_row("SELECT count(*) FROM memory_search WHERE memory_search MATCH ?", [s], |r| r.get::<_, i64>(0))
            .unwrap()
    };
    assert_eq!((count("箇条書"), count("表形式")), (1, 0));
}

#[tokio::test]
async fn stripping_memory_never_promotes_an_earlier_notification_or_skill() {
    let h = Host::new();
    let notify = "\n\n```notify\n作業完了\n```";
    let skill = "\n\n```skill-usage\n[\"demo\"]\n```";
    for block in [notify, skill] {
        h.send(&h.room, "逆順", reply(&with_ops(&format!("答え{block}"), ADD))).await;
    }
    let early = with_ops(&format!("途中{skill}"), ADD);
    h.send(&h.room, "途中投稿", Script::Posts(vec![early], "完了".into())).await;
    assert!(h.app.notifier.calls.lock().is_empty());
    assert!(h.list().iter().flat_map(|m| &m.skill_usage).all(|u| u.declared.is_empty()));
    assert_eq!(h.recall(&h.room, "読書記録"), Recall::default());
    let valid = format!("{}{notify}{skill}", with_ops("正順", "broken"));
    h.send(&h.room, "正しい順", reply(&valid)).await;
    assert_eq!(h.app.notifier.calls.lock().len(), 1);
    assert!(h
        .list()
        .iter()
        .any(|m| m.content == "正順" && m.skill_usage.as_ref().is_some_and(|u| u.declared == ["demo"])));
}
