//! 記憶の手帳: 黒板の共有と巻き取り・まとめ・想起による強化と氷室からの浮上・沈降・人間による編集。
use std::sync::Arc;

use super::channels_messages::{add_root, lobby, member_database, new_message};
use crate::infrastructure::sqlite::{
    Database, SqliteChannelRepository, SqliteMemoryRepository, SqliteMessageRepository,
};
use guild_application::ports::{ChannelRepository, MemoryRepository, MessageRepository};
use guild_domain::channel::Channel;
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::memory::{
    parse_ops, CardPatch, CardScope, Class, Kind, MemoryCard, NewCard, Op, Problem, Recall, BOARD_CHARS,
};

const DAY: i64 = 86_400_000;

struct Ledger {
    db: Arc<Database>,
    messages: SqliteMessageRepository,
    memory: SqliteMemoryRepository,
    next: std::cell::Cell<u32>,
}

impl Ledger {
    fn new() -> Self {
        let db = member_database();
        let channels = SqliteChannelRepository::new(db.clone());
        channels.insert(&lobby()).unwrap();
        channels.insert(&Channel { id: ChannelId::new("c2"), name: "別室".to_owned(), ..lobby() }).unwrap();
        add_root(&db);
        Self {
            messages: SqliteMessageRepository::new(db.clone()),
            memory: SqliteMemoryRepository::new(db.clone()),
            db,
            next: std::cell::Cell::new(0),
        }
    }

    /// agent が c1 で、記憶操作つきの返答を投稿する
    fn say(&self, agent: &str, ops: &str, at: i64) -> Result<bool, Problem> {
        self.next.set(self.next.get() + 1);
        let mut message = new_message(&format!("r{}", self.next.get()), "返答");
        message.author_id = guild_domain::author::Author::Agent(AgentId::new(agent));
        message.attachments.clear();
        message.created_at = at;
        let ops: Vec<Op> = parse_ops(ops).unwrap();
        self.messages.publish_with_memory(message, None, &ops).unwrap().1
    }

    fn recall(&self, agent: &str, channel: &str, query: &str, now: i64) -> Recall {
        self.messages.recall(&AgentId::new(agent), &ChannelId::new(channel), query, now).unwrap()
    }

    fn cards(&self, agent: &str) -> Vec<MemoryCard> {
        self.memory.list(&AgentId::new(agent)).unwrap()
    }

    fn search(&self, word: &str) -> i64 {
        let sql = "SELECT count(*) FROM memory_search WHERE memory_search MATCH ?1";
        self.db.with(|c| c.query_row(sql, [word], |r| r.get(0))).unwrap()
    }
}

fn add(scope: &str, kind: &str, body: &str) -> String {
    format!(r#"[{{"op":"ADD","scope":"{scope}","kind":"{kind}","importance":3,"body":"{body}"}}]"#)
}

#[test]
fn the_board_is_shared_by_members_rolled_and_editable_by_anyone() {
    let ledger = Ledger::new();
    assert_eq!(ledger.say("a", &add("channel", "board", "現在の目的は週報の自動化"), 1), Ok(false));
    assert!(parse_ops(&add("global", "board", "全体の黒板はない")).is_err());
    let seen = ledger.recall("b", "c1", "", 2);
    assert_eq!(seen.board, "[1,\"現在の目的は週報の自動化\"]\n");
    assert!(seen.core.is_empty() && seen.episodes.is_empty());
    assert!(ledger.recall("b", "c2", "", 2).board.is_empty(), "別のチャンネルには出さない");
    assert!(ledger.cards("a").is_empty(), "黒板は本人の手帳には入れない");
    // ほかのメンバーも置き換えられる
    assert_eq!(ledger.say("b", r#"[{"op":"SUPERSEDE","id":1,"body":"目的は月報の自動化"}]"#, 3), Ok(false));
    assert_eq!(ledger.recall("a", "c1", "", 4).board, "[2,\"目的は月報の自動化\"]\n");
    // 上限を超えたら古いものから消える
    for index in 0..4 {
        let body = format!("{index}{}", "決".repeat(250));
        assert_eq!(ledger.say("a", &add("channel", "board", &body), 10 + index), Ok(false));
    }
    let board = ledger.memory.board(&ChannelId::new("c1")).unwrap();
    assert_eq!(board.iter().map(|card| card.id).collect::<Vec<_>>(), [4, 5, 6]);
    assert!(board.iter().map(|card| card.chars as usize).sum::<usize>() <= BOARD_CHARS);
    // 書いたメンバーが消えても、黒板は残る
    ledger.db.with(|c| c.execute("UPDATE agents SET deleted_at=9 WHERE id='a'", [])).unwrap();
    assert_eq!(ledger.memory.board(&ChannelId::new("c1")).unwrap().len(), 3);
}

#[test]
fn merge_folds_fragments_into_one_lesson_and_rolls_back_on_a_missing_source() {
    let ledger = Ledger::new();
    ledger.say("a", &add("channel", "episode", "週報は箇条書きで書く"), 1).unwrap();
    ledger.say("a", &add("global", "episode", "週報は金曜に出す"), 2).unwrap();
    ledger.say("b", &add("channel", "episode", "他人のメモ"), 3).unwrap();
    let merge =
        |ids: &str| format!(r#"[{{"op":"MERGE","ids":{ids},"importance":4,"body":"週報は金曜に箇条書きで出す"}}]"#);
    assert_eq!(ledger.say("a", &merge("[1,3]"), 4), Err(Problem::Missing), "他人の記憶はまとめられない");
    assert_eq!(ledger.cards("a").len(), 2, "失敗したら元のまま");
    assert_eq!(ledger.say("a", &merge("[1,2]"), 5), Ok(true), "全体用の記憶が消えたので書き出しを作り直す");
    let cards = ledger.cards("a");
    assert_eq!(cards.len(), 1);
    let lesson = &cards[0];
    assert_eq!((lesson.kind, lesson.class, lesson.importance), (Kind::Episode, Class::Lesson, 4));
    assert_eq!(lesson.channel_id, Some(ChannelId::new("c1")), "チャンネル限定が混ざれば、まとめた先も限定");
    assert_eq!((ledger.search("箇条書"), ledger.search("金曜に")), (1, 1));
    for invalid in ["[1]", "[1,1]", "[0,2]"] {
        assert!(parse_ops(&merge(invalid)).is_err(), "{invalid}");
    }
}

#[test]
fn recall_strengthens_memories_and_resurfaces_archived_ones_only_on_a_strong_match() {
    let ledger = Ledger::new();
    ledger.say("a", &add("channel", "episode", "読書記録は表形式でまとめる"), 1).unwrap();
    assert!(ledger.recall("a", "c1", "天気の話", 10).episodes.is_empty());
    assert_eq!(ledger.cards("a")[0].recall_count, 0);
    assert!(ledger.recall("a", "c1", "読書記録の書き方", 20).episodes.contains("表形式"));
    let card = ledger.cards("a").remove(0);
    assert_eq!((card.recall_count, card.last_recalled_at), (1, Some(20)));
    // 氷室に沈めると、関係のない話題では出ない
    let sunk = CardPatch { archived: Some(true), ..Default::default() };
    assert_eq!(ledger.memory.update(card.id, &sunk, 30).unwrap().unwrap().archived_at, Some(30));
    assert!(ledger.recall("a", "c1", "天気の話", 40).episodes.is_empty());
    assert!(ledger.messages.generated_memory(&AgentId::new("a")).unwrap().is_empty());
    // 話題に当たれば浮かび上がり、現役に戻る
    assert!(ledger.recall("a", "c1", "読書記録はどうする", 50).episodes.contains("表形式"));
    let card = ledger.cards("a").remove(0);
    assert_eq!((card.archived_at, card.recall_count, card.last_recalled_at), (None, 2, Some(50)));
}

#[test]
fn sweep_sinks_weak_memories_and_deletes_expired_scratch_notes() {
    let ledger = Ledger::new();
    let ops = r#"[{"op":"ADD","scope":"global","kind":"episode","importance":1,"body":"弱いメモ"},
{"op":"ADD","scope":"channel","kind":"episode","importance":5,"class":"lesson","body":"長く残す教訓"},
{"op":"ADD","scope":"channel","kind":"episode","importance":3,"class":"scratch","body":"作業中の一時メモ"},
{"op":"ADD","scope":"global","kind":"core","importance":1,"body":"刻印は沈まない"}]"#;
    ledger.say("a", &ops.replace('\n', ""), 0).unwrap();
    let quiet = ledger.memory.sweep(DAY).unwrap();
    assert!(!quiet.changed(), "新しいうちは何も変えない");
    let sweep = ledger.memory.sweep(200 * DAY).unwrap();
    assert_eq!((sweep.sunk, sweep.expired, sweep.owners.clone()), (1, 1, vec![AgentId::new("a")]));
    let cards = ledger.cards("a");
    let state: Vec<_> = cards.iter().map(|card| (card.body.as_str(), card.archived_at.is_some())).collect();
    assert_eq!(state, [("弱いメモ", true), ("長く残す教訓", false), ("刻印は沈まない", false)]);
    assert_eq!(ledger.search("一時メモ"), 0);
    assert!(!ledger.memory.sweep(200 * DAY).unwrap().changed(), "沈めたものは数え直さない");
}

#[test]
fn the_human_can_pin_rescope_edit_and_forget_within_the_same_limits() {
    let ledger = Ledger::new();
    let owner = AgentId::new("a");
    let card = |kind, body: &str| NewCard {
        agent_id: Some(owner.clone()),
        channel_id: None,
        kind,
        class: Class::Note,
        importance: 3,
        body: body.to_owned(),
    };
    let pinned = "原則".repeat(145);
    for _ in 0..4 {
        ledger.memory.insert(&card(Kind::Core, &pinned), 1).unwrap().unwrap();
    }
    assert_eq!(ledger.memory.insert(&card(Kind::Core, &pinned), 1).unwrap(), Err(Problem::Full));
    let note = ledger.memory.insert(&card(Kind::Episode, "週報の締め切りは金曜日"), 2).unwrap().unwrap();
    assert_eq!(ledger.cards("a").len(), 5, "容量を超えた刻印は保存しない");
    let pin = CardPatch { kind: Some(Kind::Core), ..Default::default() };
    assert_eq!(ledger.memory.update(note.id, &pin, 3).unwrap(), Err(Problem::Full), "昇格も同じ容量で止める");
    let edit = CardPatch {
        body: Some("週報の締め切りは木曜日".to_owned()),
        scope: Some(CardScope::Channel { channel_id: ChannelId::new("c2") }),
        class: Some(Class::Lesson),
        ..Default::default()
    };
    let edited = ledger.memory.update(note.id, &edit, 4).unwrap().unwrap();
    assert_eq!((edited.channel_id.clone(), edited.class), (Some(ChannelId::new("c2")), Class::Lesson));
    assert_eq!((ledger.search("金曜日"), ledger.search("木曜日")), (0, 1), "検索の索引も直す");
    assert!(ledger.recall("a", "c1", "週報の締め切り", 5).episodes.is_empty(), "別のチャンネル限定は出さない");
    let bad = CardPatch { body: Some(" 前後に空白 ".to_owned()), ..Default::default() };
    assert_eq!(ledger.memory.update(note.id, &bad, 6).unwrap(), Err(Problem::Format));
    let board =
        NewCard { agent_id: None, channel_id: Some(ChannelId::new("c1")), ..card(Kind::Board, "人間の決定") };
    let board = ledger.memory.insert(&board, 7).unwrap().unwrap();
    assert_eq!(ledger.memory.update(board.id, &pin, 8).unwrap(), Err(Problem::Format), "黒板は本文だけ直せる");
    assert_eq!(ledger.memory.forget_topic(&owner, "原則").unwrap(), 4);
    assert_eq!(ledger.memory.delete(note.id).unwrap().map(|card| card.id), Some(note.id));
    assert!(ledger.cards("a").is_empty() && ledger.memory.delete(note.id).unwrap().is_none());
    assert_eq!(ledger.memory.board(&ChannelId::new("c1")).unwrap().len(), 1, "話題ごと忘れても黒板は残す");
}
