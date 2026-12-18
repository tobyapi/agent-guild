//! 記憶の規則: 忘却の力学（減衰と沈降）、記憶操作の読み取り、想起の前置き、棚卸しの案内。

use guild_domain::memory::{
    expired, parse_ops, retention, sunk, Class, Kind, Op, Recall, Scope, MERGE_SOURCES, SCRATCH_TTL_DAYS,
    SINK_THRESHOLD,
};

const DAY: i64 = 86_400_000;

#[test]
fn retention_decays_by_class_and_recall_strengthens_it() {
    let fresh = retention(3, 0, Class::Note, 0);
    assert!((fresh - 3.0).abs() < 1e-9, "使った直後は重要度そのもの");
    // 半減期: 作業メモ3日・ふつう30日・教訓180日
    for (class, days) in [(Class::Scratch, 3), (Class::Note, 30), (Class::Lesson, 180)] {
        let half = retention(4, 0, class, days * DAY);
        assert!((half - 2.0).abs() < 1e-6, "{class:?}: {half}");
    }
    let idle = 60 * DAY;
    assert!(retention(3, 5, Class::Note, idle) > retention(3, 0, Class::Note, idle), "使うほど残る");
    assert!(retention(5, 0, Class::Note, idle) > retention(1, 0, Class::Note, idle), "重要なほど残る");
    assert!(retention(3, 0, Class::Lesson, idle) > retention(3, 0, Class::Scratch, idle));
}

#[test]
fn weak_memories_sink_and_only_scratch_notes_expire() {
    assert!(!sunk(3, 0, Class::Note, 0));
    assert!(retention(1, 0, Class::Note, 90 * DAY) < SINK_THRESHOLD && sunk(1, 0, Class::Note, 90 * DAY));
    assert!(!sunk(5, 8, Class::Lesson, 90 * DAY), "よく使う教訓は沈まない");
    let ttl = SCRATCH_TTL_DAYS as i64;
    assert!(!expired(Class::Scratch, ttl * DAY), "期限ちょうどまでは残す");
    assert!(expired(Class::Scratch, (ttl + 1) * DAY));
    assert!(!expired(Class::Note, 400 * DAY) && !expired(Class::Lesson, 400 * DAY));
}

#[test]
fn ops_cover_the_board_classes_and_the_edit_operations() {
    let ops = parse_ops(
        r#"[{"op":"ADD","scope":"channel","kind":"board","importance":4,"body":"目的: 集計を金曜までに"},{"op":"ADD","scope":"global","kind":"episode","class":"lesson","importance":5,"body":"期間を先に確かめる"},{"op":"SUPERSEDE","id":3,"body":"定例は15時"},{"op":"FORGET","id":7},{"op":"MERGE","ids":[2,5,9],"importance":4,"body":"集計の前に期間と単位を確かめる"}]"#,
    )
    .unwrap();
    assert!(matches!(&ops[0], Op::Add { scope: Scope::Channel, kind: Kind::Board, class: Class::Note, .. }));
    assert!(matches!(&ops[1], Op::Add { scope: Scope::Global, class: Class::Lesson, importance: 5, .. }));
    assert!(matches!(&ops[2], Op::Supersede { id: 3, .. }));
    assert!(matches!(&ops[3], Op::Forget { id: 7 }));
    assert!(matches!(&ops[4], Op::Merge { ids, importance: 4, .. } if ids == &[2, 5, 9]));
}

#[test]
fn malformed_ops_are_rejected_as_a_whole() {
    let merge = |ids: &str| format!(r#"[{{"op":"MERGE","ids":{ids},"importance":3,"body":"まとめ"}}]"#);
    assert!(parse_ops(&merge("[1,2]")).is_ok());
    let too_many: Vec<String> = (1..=*MERGE_SOURCES.end() + 1).map(|id| id.to_string()).collect();
    for ids in ["[1]", "[1,1]", "[0,2]", "[-1,2]", &format!("[{}]", too_many.join(","))] {
        assert!(parse_ops(&merge(ids)).is_err(), "{ids}");
    }
    for bad in [
        r#"[{"op":"ADD","scope":"global","kind":"board","importance":3,"body":"黒板は全体に書けない"}]"#,
        r#"[{"op":"ADD","scope":"channel","kind":"episode","class":"forever","importance":3,"body":"知らない種類"}]"#,
        r#"[{"op":"FORGET","id":0}]"#,
        r#"[{"op":"SUPERSEDE","id":3,"body":""}]"#,
        r#"[{"op":"DROP","id":3}]"#,
    ] {
        assert!(parse_ops(bad).is_err(), "{bad}");
    }
}

#[test]
fn recalled_memory_is_put_before_the_conversation_with_the_board_last() {
    let prompt = "# この会話\n…".to_owned();
    assert_eq!(Recall::default().prefix(prompt.clone()), prompt, "何もなければ足さない");
    let recall =
        Recall {
            core: "1 出典を添える".into(), episodes: "4 定例は金曜".into(), board: "9 目的: 集計".into()
        };
    let text = recall.prefix(prompt.clone());
    let (core, episodes, board, conversation) =
        (text.find("1 出典を添える"), text.find("4 定例は金曜"), text.find("9 目的: 集計"), text.find("# この会話"));
    assert!(core < episodes && episodes < board && board < conversation, "{text}");
    assert!(text.contains("# チャンネルの黒板"));
    let board_only = Recall { board: "9 目的: 集計".into(), ..Recall::default() }.prefix(prompt);
    assert!(board_only.contains("# チャンネルの黒板") && board_only.ends_with("# この会話\n…"));
}
