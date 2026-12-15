use crate::support::{
    runtime::{reply, Script},
    TestApp,
};
use agent_guild_lib::infrastructure::{sqlite::*, workspace::FsWorkspace};
use guild_application::ports::{DelegationRepository, MessageFilter, MessageRepository, Workspace};
use guild_domain::{
    agent::Agent,
    channel::Channel,
    delegation::{DelegationStatus, SubtaskStatus},
    memory::Recall,
    message::Message,
    storage::StorageSource,
};
use std::{fs, path::PathBuf, sync::Arc};

pub struct Host {
    pub app: TestApp,
    pub db: Arc<Database>,
    pub manager: Agent,
    pub worker: Agent,
    pub room: Channel,
    pub other: Channel,
    root: PathBuf,
}

impl Drop for Host {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.root).unwrap_or_else(|error| panic!("片付け: {error:?}"));
    }
}

impl Host {
    pub fn new() -> Self {
        let root = std::env::temp_dir().join(format!("guild-memory-{}", uuid::Uuid::new_v4()));
        let db = Arc::new(Database::open_in_memory().unwrap_or_else(|error| panic!("テスト用 DB: {error:?}")));
        let workspace = Arc::new(FsWorkspace::new(&root));
        let app = TestApp::assemble(StorageSource::Default, Default::default(), Default::default(), |ports| {
            ports.agents = Arc::new(SqliteAgentRepository::new(db.clone()));
            ports.channels = Arc::new(SqliteChannelRepository::new(db.clone()));
            ports.messages = Arc::new(SqliteMessageRepository::new(db.clone()));
            ports.delegations = Arc::new(SqliteDelegationRepository::new(db.clone()));
            ports.workspace = workspace.clone();
        });
        let manager = app.agent("manager", "カナメ");
        let worker = app.agent("worker", "ハル");
        for agent in [&manager, &worker] {
            fs::create_dir_all(workspace.work_dir(&agent.id)).unwrap_or_else(|error| panic!("作業場所: {error:?}"));
        }
        let room = app.channel("記録", &[&manager, &worker]);
        let other = app.channel("別室", &[&manager, &worker]);
        Self { app, db, manager, worker, room, other, root }
    }

    fn work(&self) -> PathBuf {
        FsWorkspace::new(&self.root).work_dir(&self.manager.id)
    }

    pub fn repo(&self) -> SqliteMessageRepository {
        SqliteMessageRepository::new(self.db.clone())
    }

    fn list(&self) -> Vec<Message> {
        self.repo()
            .list(&self.room.id, MessageFilter::All, None, 100)
            .unwrap_or_else(|error| panic!("発言の取得: {error:?}"))
    }

    pub fn recall(&self, room: &Channel, query: &str) -> Recall {
        self.repo()
            .recall(&self.manager.id, &room.id, query, 2_000_000)
            .unwrap_or_else(|error| panic!("想起: {error:?}"))
    }

    async fn send(&self, room: &Channel, query: &str, script: Script) {
        self.app.runtime.script(self.manager.id.as_str(), script);
        self.app
            .services
            .conversation
            .send_human_message(&room.id, query, &[])
            .unwrap_or_else(|error| panic!("依頼の送信: {error:?}"));
        self.app.settle().await;
    }

    fn prompt(&self) -> String {
        let requests = self.app.runtime.requests_for(self.manager.id.as_str());
        let last = requests.last().unwrap_or_else(|| panic!("依頼がありません"));
        format!("{}\n{}", last.system_prompt, last.prompt)
    }
}

pub fn with_ops(body: &str, json: &str) -> String {
    format!("{body}\n\n```memory-ops\n{json}\n```")
}

const SPLIT: &str = "調査をお願いします。\n\n```tasks\n@ハル: 原因を確認\n```";
const BAD_ID: &str =
    r#"[{"op":"ADD","scope":"global","kind":"episode","importance":5,"body":"後戻り試験"},{"op":"FORGET","id":999}]"#;
const ADD: &str = r#"[{"op":"ADD","scope":"global","kind":"episode","importance":4,"body":"読書記録は箇条書きにする。"},{"op":"ADD","scope":"global","kind":"core","importance":5,"body":"敬称はさん付け。"}]"#;

#[tokio::test]
async fn rollback_and_bad_json_do_not_interrupt_task_or_report() {
    for bad in [BAD_ID, "[broken", "[]"] {
        let h = Host::new();
        h.app.runtime.script(h.worker.id.as_str(), reply(&with_ops("原因を確認したよ。", BAD_ID)));
        h.app.runtime.script(h.manager.id.as_str(), reply(&with_ops(SPLIT, bad)));
        h.send(&h.room, "原稿の調査", reply(&with_ops("まとめました。", BAD_ID))).await;
        let messages = h.list();
        let split = messages.iter().find(|m| m.content == SPLIT).unwrap();
        let delegation =
            SqliteDelegationRepository::new(h.db.clone()).get(split.delegation_id.as_ref().unwrap()).unwrap().unwrap();
        assert_eq!(delegation.status, DelegationStatus::Done);
        assert_eq!(delegation.subtasks[0].status, SubtaskStatus::Done);
        let result = messages.iter().find(|m| m.content == "原因を確認したよ。").unwrap();
        assert_eq!(delegation.subtasks[0].result_message_id.as_ref(), Some(&result.id));
        let summary = messages.iter().find(|m| m.content == "まとめました。").unwrap();
        assert_eq!(delegation.summary_message_id.as_ref(), Some(&summary.id));
        assert_eq!(messages.iter().filter(|m| m.content.contains("記憶")).count(), 3);
        assert!(messages.iter().all(|m| !m.content.contains("memory-ops") && !m.content.contains("後戻り試験")));
        assert_eq!(h.recall(&h.room, "後戻り試験"), Recall::default());
        assert_eq!(h.repo().generated_memory(&h.worker.id).unwrap(), "");
        assert!(!h.work().join("MEMORY.generated.md").exists());
        assert_eq!(h.app.runtime.requests_for(h.manager.id.as_str()).len(), 2);
    }
}

#[tokio::test]
async fn full_core_rolls_back_the_whole_batch_and_keeps_reply() {
    let h = Host::new();
    let mut ops = vec![crate::scenario::add("global", "core", 5, &"字".repeat(300)); 4];
    ops.insert(0, crate::scenario::add("global", "episode", 5, "前半登録分"));
    h.send(&h.room, "容量超過", reply(&with_ops("答えは残る", &serde_json::json!(ops).to_string()))).await;
    assert_eq!(h.recall(&h.room, "前半登録分"), Recall::default());
    assert!(h.list().iter().any(|m| m.content == "答えは残る"));
    assert!(h.list().iter().any(|m| m.content.contains("刻印の容量")));
    assert_eq!(h.repo().generated_memory(&h.manager.id).unwrap(), "");
}

#[tokio::test]
async fn readonly_backend_and_disabled_tools_ignore_operations_with_notice() {
    for tools_off in [false, true] {
        let h = Host::new();
        {
            let mut backends = h.app.runtime.backends.lock();
            if tools_off {
                backends[0].tools_option = Some("enableTools".into());
            } else {
                backends[0].capabilities.write_files = false;
            }
        }
        h.send(&h.room, "保存できる？", reply(&with_ops("本文", ADD))).await;
        assert_eq!(h.recall(&h.room, "読書記録"), Recall::default());
        assert!(h.list().iter().any(|m| m.content == "本文"));
        assert!(h.list().iter().any(|m| m.content.contains("MEMORY.md") && m.content.contains("無視")));
        assert!(!h.work().join("MEMORY.generated.md").exists());
    }
}

#[tokio::test]
async fn five_conditions_and_generated_file_is_output_only() {
    let h = Host::new();
    let manual = h.work().join("MEMORY.md");
    let generated = h.work().join("MEMORY.generated.md");
    fs::write(&manual, "手書きのメモ\r\n").unwrap();
    let query = "先月の読書記録をまとめて";
    h.send(&h.room, "好みを覚えて", reply(&with_ops("覚えたよ。", ADD))).await;
    let snapshot = fs::read_to_string(&generated).unwrap();
    assert!(snapshot.contains("箇条書き") && snapshot.contains("さん付け"));
    let local = crate::scenario::add("channel", "episode", 5, "読書記録の下書きは青い表紙。");
    h.send(&h.other, "別の仕事", reply(&with_ops("了解。", &serde_json::json!([local]).to_string()))).await;
    assert_eq!(fs::read_to_string(&generated).unwrap(), snapshot);
    h.send(&h.room, query, reply("調べました。")).await;
    let before = h.prompt();
    assert_eq!(before.matches("箇条書きにする。").count(), 1);
    assert_eq!(before.matches("敬称はさん付け。").count(), 1);
    assert_eq!(before.matches("手書きのメモ").count(), 1);
    assert!(!before.contains("青い表紙"));
    let replace = r#"[{"op":"SUPERSEDE","id":1,"body":"読書記録は表形式にする。"}]"#;
    h.send(&h.room, "更新して", reply(&with_ops("更新したよ。", replace))).await;
    let updated = fs::read_to_string(&generated).unwrap();
    assert!(updated.contains("表形式") && !updated.contains("箇条書き"));
    h.send(&h.room, query, reply("確認しました。")).await;
    let after = h.prompt();
    assert_eq!(after.matches("読書記録は表形式にする。").count(), 1);
    assert!(!after.contains("箇条書きにする。"));
    h.send(&h.room, "消して", reply(&with_ops("消したよ。", r#"[{"op":"FORGET","id":4}]"#))).await;
    let gone = fs::read_to_string(&generated).unwrap();
    assert!(gone.contains("さん付け") && !gone.contains("表形式") && !gone.contains("青い表紙"));
    fs::write(&generated, format!("{snapshot}{updated}")).unwrap();
    h.send(&h.room, query, reply("確認しました。")).await;
    let last = h.prompt();
    assert!(!last.contains("箇条書きにする。") && !last.contains("読書記録は表形式にする。"));
    assert_eq!(last.matches("敬称はさん付け。").count(), 1);
    assert!(h.recall(&h.room, query).episodes.is_empty());
    assert!(h.recall(&h.other, query).episodes.contains("青い表紙"));
    assert_eq!(fs::read_to_string(&manual).unwrap(), "手書きのメモ\r\n");
}

#[tokio::test]
async fn pass_reaction_and_interim_never_apply_or_expose_controls() {
    let h = Host::new();
    for pass in ["[PASS]", "カナメ: [PASS:react=👀]"] {
        let interim = with_ops("途中です。", ADD);
        let final_text = with_ops(pass, ADD);
        h.send(&h.room, "試験", Script::Posts(vec![interim], final_text)).await;
        assert_eq!(h.recall(&h.room, "読書記録"), Recall::default());
    }
    assert_eq!(h.list().iter().filter(|m| m.content == "途中です。").count(), 2);
    assert!(h.list().iter().all(|m| !m.content.contains("[PASS") && !m.content.contains("memory-ops")));
}

mod integration;
mod permissions;
