use crate::support::runtime::{reply, Script};
use crate::support::TestApp;
use guild_domain::author::MemberId;
use guild_domain::delegation::{DelegationStatus, SubtaskStatus};

const TASK: &str = "```tasks\n@ハル: 検証\n```";
const ASK: &str = "@ロジカ 確認して";
const REACT: &str = "[PASS:react=👀 note=\"@別人 保存だけ\"]\n```skill-usage\n[\"sample\"]\n```";

#[tokio::test]
async fn delegated_consultation_returns_to_the_worker_before_settlement() {
    let app = TestApp::new();
    let m = app.agent("manager", "進行");
    let w = app.agent("worker", "ハル");
    let b = app.agent("expert", "ロジカ");
    let ch = app.channel("相談", &[&m, &w, &b]);
    app.runtime.script(m.id.as_str(), reply(TASK));
    app.runtime.script(w.id.as_str(), reply(ASK));
    app.runtime.script(b.id.as_str(), reply(REACT));
    app.runtime.script(w.id.as_str(), reply("検証結果"));
    app.runtime.script(m.id.as_str(), reply("完了"));
    app.services.conversation.send_human_message(&ch.id, "お願い", &[]).unwrap();
    app.settle().await;

    let turns = app.runtime.requests_for(w.id.as_str());
    assert_eq!(turns.len(), 2);
    assert!(turns[1].prompt.contains("ロジカは 👀 で反応しました（回答なし）"));
    assert!(!turns[1].prompt.contains("保存だけ"));
    let messages = app.messages(&ch);
    let id = |s: &str| messages.iter().find(|msg| msg.content == s).unwrap().id.clone();
    let question = id(ASK);
    let changes = app.events.delegations.lock();
    assert!(changes.iter().all(|d| d.subtasks[0].result_message_id.as_ref() != Some(&question)));
    let done = changes.last().unwrap();
    assert_eq!(done.status, DelegationStatus::Done);
    assert_eq!(done.subtasks[0].result_message_id, Some(id("検証結果")));
    let rows = app.store.reactions.lock();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].target, question);
    assert_eq!(rows[0].actor, MemberId::Agent(b.id.clone()));
    assert_eq!(rows[0].emoji, "👀");
    assert_eq!(rows[0].note.as_deref(), Some("@別人 保存だけ"));
}

#[tokio::test]
async fn mention_returns_once_and_a_reaction_to_the_return_stops() {
    for consult in [false, true] {
        let app = TestApp::new();
        let w = app.agent("worker", "ハル");
        let b = app.agent("expert", "ロジカ");
        let outside = app.agent("expert", "別人");
        let ch = app.channel("相談", &[&w, &b]);
        if consult {
            app.runtime.script(w.id.as_str(), reply(ASK));
            app.runtime.script(w.id.as_str(), reply(REACT));
        }
        app.runtime.script(b.id.as_str(), reply(REACT));
        let prompt = if consult { "@ハル 相談" } else { "@ロジカ 依頼" };
        app.services.conversation.send_human_message(&ch.id, prompt, &[]).unwrap();
        app.settle().await;
        let n = if consult { 2 } else { 1 };
        assert_eq!(app.runtime.requests.lock().len(), if consult { 3 } else { 1 });
        let turns = app.runtime.requests_for(w.id.as_str());
        if consult {
            assert_eq!(turns.len(), 2);
            assert_eq!(turns.iter().filter(|r| r.prompt.contains("# 相談の結果が届きました")).count(), 1);
            assert_eq!(turns[1].prompt.matches("ロジカは 👀 で反応しました（回答なし）").count(), 1);
            assert!(!turns[1].prompt.contains("保存だけ"));
        } else {
            assert!(turns.is_empty());
        }
        assert_eq!(app.runtime.requests_for(b.id.as_str()).len(), 1);
        assert_eq!(app.events.messages.lock().len(), n);
        assert_eq!(app.messages(&ch).len(), n);
        assert!(!app.store.channels.lock().iter().find(|c| c.id == ch.id).unwrap().has_agent(&outside.id));
        assert!(app.store.delegations.lock().is_empty());
        assert!(app.notifier.calls.lock().is_empty());
        assert_eq!(app.store.reactions.lock().len(), 1);
    }
}

#[tokio::test]
async fn task_and_report_reactions_settle_even_without_a_trigger() {
    for failed in [false, true] {
        let app = TestApp::new();
        let m = app.agent("manager", "進行");
        let w = app.agent("worker", "ハル");
        let ch = app.channel("作業", &[&m, &w]);
        app.runtime.script(m.id.as_str(), reply(TASK));
        app.runtime.script(w.id.as_str(), reply(if failed { REACT } else { "結果" }));
        app.runtime.script(m.id.as_str(), reply(REACT));
        app.services.conversation.send_human_message(&ch.id, "進めて", &[]).unwrap();
        app.settle().await;
        let ds = app.store.delegations.lock();
        assert_eq!(ds.len(), 1);
        assert_eq!(ds[0].status, DelegationStatus::Done);
        assert_eq!(ds[0].subtasks[0].status, if failed { SubtaskStatus::Failed } else { SubtaskStatus::Done });
        if failed {
            assert_eq!(ds[0].subtasks[0].note.as_deref(), Some("👀 回答がありませんでした"));
        }
        assert!(ds[0].summary_message_id.is_none());
        assert_eq!(app.runtime.requests_for(m.id.as_str()).len(), 2);
        assert_eq!(app.store.reactions.lock().len(), 1);
    }
}

#[tokio::test]
async fn examples_are_posts_and_interim_controls_do_not_run() {
    let app = TestApp::new();
    let m = app.agent("manager", "進行");
    let ch = app.channel("例", &[&m]);
    let examples = ["例 `[PASS:react=👍]` です", "[PASS: 230件]", "> [PASS:react=👀]", "```text\n[PASS:react=👍]\n```"];
    app.runtime.script(
        m.id.as_str(),
        Script::Posts(
            vec![REACT.into(), examples[0].into(), examples[1].into(), examples[2].into()],
            examples[3].into(),
        ),
    );
    app.services.conversation.send_human_message(&ch.id, "例", &[]).unwrap();
    app.settle().await;
    let messages = app.messages(&ch);
    assert_eq!(messages[1..].iter().map(|m| m.content.as_str()).collect::<Vec<_>>(), examples);
    assert!(app.store.reactions.lock().is_empty());
}

#[tokio::test]
async fn final_examples_are_preserved_and_conflicting_controls_do_not_run() {
    let app = TestApp::new();
    let m = app.agent("manager", "進行");
    let ch = app.channel("例", &[&m]);
    let _outside = app.agent("worker", "ハル");
    let examples = ["説明 `[PASS:react=👍]` 以上", "[PASS: 230件]"];
    for text in examples {
        app.runtime.script(m.id.as_str(), reply(text));
        app.services.conversation.send_human_message(&ch.id, "説明", &[]).unwrap();
        app.settle().await;
        assert_eq!(app.messages(&ch).last().unwrap().content, text);
    }
    for other in ["```memory-ops\n[]\n```", TASK, "\n```notify\n通知\n```"] {
        app.runtime.script(m.id.as_str(), reply(&format!("[PASS:react=👀]\n{other}")));
        app.services.conversation.send_human_message(&ch.id, "確認", &[]).unwrap();
        app.settle().await;
    }
    assert_eq!(app.messages(&ch).len(), 8);
    assert_eq!(app.messages(&ch).iter().filter(|m| m.content.contains("無回答（PASS）や相槌")).count(), 1);
    assert_eq!(app.runtime.requests.lock().len(), 5);
    assert!(app.store.reactions.lock().is_empty());
    assert!(app.store.delegations.lock().is_empty());
    assert!(app.notifier.calls.lock().is_empty());
}
