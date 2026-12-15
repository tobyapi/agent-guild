//! ⑤と⑥の境界を実際の dispatcher と SQLite で確認する。
use super::*;

const PASS_NOTICE: &str = "無回答（PASS）や相槌と併用できないため、記憶操作を無視しました。";
const FORMAT_NOTICE: &str = "記憶操作の書式または組み合わせが不正なため無視しました。";

fn assert_no_writes(h: &Host, notice: Option<&str>) {
    let path = h.root.join("observed.db");
    h.db.export_to(&path).unwrap_or_else(|err| panic!("DB の書き出し: {err:?}"));
    let db = rusqlite::Connection::open(&path).unwrap_or_else(|err| panic!("DB の再読: {err}"));
    for table in ["memory_cards", "message_reactions"] {
        let sql = format!("SELECT count(*) FROM {table}");
        let count =
            db.query_row(&sql, [], |row| row.get::<_, i64>(0)).unwrap_or_else(|err| panic!("{table} の確認: {err}"));
        assert_eq!(count, 0, "{table}");
    }
    let messages = h.list();
    for kind in [PASS_NOTICE, FORMAT_NOTICE] {
        assert_eq!(messages.iter().filter(|m| m.content.ends_with(kind)).count(), usize::from(notice == Some(kind)));
    }
    assert!(messages.iter().all(|m| !m.content.contains("読書記録") && !m.content.contains("memory-ops")));
}

#[tokio::test]
async fn incompatible_reaction_is_not_saved_with_or_without_a_caller() {
    for consult in [false, true] {
        let h = Host::new();
        let answer = with_ops("[PASS:react=👀]", ADD);
        if consult {
            h.app.runtime.script(h.worker.id.as_str(), reply("@カナメ 確認をお願いします"));
            h.app.runtime.script(h.worker.id.as_str(), reply("続けます"));
        }
        let prompt = if consult { "@ハル 調査" } else { "@カナメ 記録" };
        h.send(&h.room, prompt, reply(&answer)).await;
        assert_no_writes(&h, Some(PASS_NOTICE));
        let runs = h.app.runtime.requests_for(h.worker.id.as_str());
        if consult {
            assert_eq!(runs.len(), 2);
            assert!(runs[1].prompt.contains("# 相談の結果が届きました"));
            assert!(runs[1].prompt.contains("カナメ は回答しませんでした"));
            assert_eq!(h.list().last().unwrap().content, "続けます");
        } else {
            assert!(runs.is_empty());
            assert_eq!(h.list().len(), 2);
        }
        assert_eq!(h.app.runtime.requests_for(h.manager.id.as_str()).len(), 1);
    }
}

#[tokio::test]
async fn malformed_blocks_preserve_the_post_and_finish_the_task_and_report() {
    let mem = with_ops("", ADD);
    let (body, tasks) = SPLIT.split_once("\n\n").unwrap();
    for raw in [
        format!("{SPLIT}{}", mem.trim_end_matches('`')),
        format!("{SPLIT}{mem}{mem}"),
        format!("{body}{mem}\n{tasks}"),
        format!("{SPLIT}{mem}\n追記です"),
        format!("{SPLIT}{}", mem.replace("memory-ops", "Memory-Ops")),
    ] {
        let h = Host::new();
        h.app.runtime.script(h.worker.id.as_str(), reply("調査結果"));
        h.app.runtime.script(h.manager.id.as_str(), reply(&raw));
        h.send(&h.room, "調査", reply("まとめ")).await;
        assert_no_writes(&h, Some(FORMAT_NOTICE));
        let messages = h.list();
        let split = messages.iter().find(|m| m.delegation_id.is_some()).unwrap();
        assert!(split.content.starts_with(body) && split.content.contains(tasks), "{raw}");
        assert_eq!(split.content.contains("追記です"), raw.contains("追記です"));
        let d =
            SqliteDelegationRepository::new(h.db.clone()).get(split.delegation_id.as_ref().unwrap()).unwrap().unwrap();
        assert_eq!(d.status, DelegationStatus::Done);
        assert_eq!(d.subtasks.len(), 1);
        assert_eq!(d.subtasks[0].status, SubtaskStatus::Done);
        assert_eq!(d.summary_message_id.as_ref(), Some(&messages.iter().find(|m| m.content == "まとめ").unwrap().id));
    }
}

#[tokio::test]
async fn literal_pass_in_prose_leaves_a_pass_notice() {
    let h = Host::new();
    h.send(&h.room, "説明", reply(&with_ops("例は[PASS]です", ADD))).await;
    assert!(h.list().iter().any(|m| m.content == "例はです"));
    assert_no_writes(&h, Some(PASS_NOTICE));
}

#[tokio::test]
async fn mixed_reaction_posts_only_prose_without_saving_or_routing_the_note() {
    let h = Host::new();
    let token = r#"[PASS:react=👀 note="@ハル 相談"]"#;
    for raw in [format!("{token}回答"), format!("回{token}答"), format!("回答{token}"), format!("{token}回答{token}")]
    {
        h.send(&h.room, "説明", reply(&raw)).await;
        assert_eq!(h.list().last().unwrap().content, "回答");
    }
    assert!(h.app.runtime.requests_for(h.worker.id.as_str()).is_empty());
    assert_no_writes(&h, None);
}

#[tokio::test]
async fn pass_in_examples_allows_publishing_with_memory() {
    let h = Host::new();
    let body = "説明 `[PASS]`\n> [PASS]\n```text\n[PASS]\n```";
    h.send(&h.room, "説明", reply(&with_ops(body, ADD))).await;
    assert_eq!(h.list().len(), 2);
    assert!(h.list().last().unwrap().content.starts_with("説明"));
    assert!(h.repo().generated_memory(&h.manager.id).unwrap().contains("箇条書き"));
}
