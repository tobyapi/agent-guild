//! 記憶の棚卸し（夢見整理）と黒板を、実物の SQLite で通す。
use super::*;
use guild_application::ports::AgentRepository;
use guild_domain::autonomy::AutonomyMode;
use guild_domain::memory::{Class, Kind};

const FRAGMENTS: [&str; 3] = ["集計は月初に行う。", "集計の単位は件数。", "集計の期間は先月分。"];

#[tokio::test]
async fn consolidation_shows_the_fragments_and_merges_them_into_one_lesson() {
    let h = Host::new();
    let mut agent = h.manager.clone();
    agent.autonomy_mode = AutonomyMode::Consolidate;
    SqliteAgentRepository::new(h.db.clone()).update(&agent).unwrap();
    let ops: Vec<_> = FRAGMENTS.iter().map(|body| crate::scenario::add("global", "episode", 2, body)).collect();
    h.send(&h.room, "覚えて", reply(&with_ops("覚えたよ。", &serde_json::json!(ops).to_string()))).await;

    let merge = r#"[{"op":"MERGE","ids":[1,2,3],"importance":4,"body":"集計は月初に先月分を件数で出す。"}]"#;
    h.app.runtime.script(h.manager.id.as_str(), reply(&with_ops("3件を1つの教訓にまとめました。", merge)));
    h.app.services.autonomy.run_now(&h.manager.id).unwrap();
    h.app.settle().await;

    let prompt = h.prompt();
    assert!(prompt.contains("# 記憶の棚卸し"), "{prompt}");
    for fragment in FRAGMENTS {
        assert!(prompt.contains(fragment), "{fragment}");
    }
    let cards = h.app.services.memory.ledger(&h.manager.id).unwrap().cards;
    assert_eq!(cards.len(), 1, "元の断片は消える");
    assert_eq!((cards[0].kind, cards[0].class, cards[0].importance), (Kind::Episode, Class::Lesson, 4));
    assert_eq!(cards[0].body, "集計は月初に先月分を件数で出す。");
    assert!(h.list().iter().any(|m| m.content == "3件を1つの教訓にまとめました。"));
    assert!(h.recall(&h.room, "集計の単位").episodes.contains("件数で出す"));
    // 教訓は棚卸しの候補に戻らない
    assert!(h.app.services.autonomy.run_now(&h.manager.id).is_err());
}

#[tokio::test]
async fn the_board_is_shared_by_the_members_and_stays_in_its_channel() {
    let h = Host::new();
    let note = crate::scenario::add("channel", "board", 4, "目的: 集計を金曜までに出す。");
    h.send(&h.room, "方針を書いて", reply(&with_ops("黒板に書いたよ。", &serde_json::json!([note]).to_string()))).await;
    assert_eq!(h.app.services.memory.board(&h.room.id).unwrap().len(), 1);
    assert!(h.app.services.memory.board(&h.other.id).unwrap().is_empty());
    assert!(h.app.services.memory.ledger(&h.manager.id).unwrap().cards.is_empty(), "黒板は本人の手帳に混ぜない");

    // 同じチャンネルの別のメンバーにも渡る。別のチャンネルには渡らない
    h.app.runtime.script(h.worker.id.as_str(), reply("了解です。"));
    h.app.services.conversation.send_human_message(&h.room.id, "@ハル 進めて", &[]).unwrap();
    h.app.settle().await;
    let worker = h.app.runtime.requests_for(h.worker.id.as_str()).pop().unwrap();
    assert!(worker.prompt.contains("# チャンネルの黒板") && worker.prompt.contains("集計を金曜までに出す。"));
    h.send(&h.other, "別の話", reply("了解。")).await;
    assert!(!h.prompt().contains("集計を金曜までに出す。"));

    // 人間が黒板を直すと、次の実行から新しい内容が渡る
    let card = h.app.services.memory.board(&h.room.id).unwrap().remove(0);
    let patch = guild_domain::memory::CardPatch {
        body: Some("目的: 集計を木曜までに出す。".into()),
        ..Default::default()
    };
    h.app.services.memory.update(card.id, patch).unwrap();
    h.send(&h.room, "確認", reply("確認したよ。")).await;
    assert!(h.prompt().contains("木曜までに出す。") && !h.prompt().contains("金曜までに出す。"));
}
