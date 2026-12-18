use super::host::Host;
use guild_application::ports::MessageRepository;
use guild_domain::{
    agent::Agent,
    author::Author,
    channel::Channel,
    ids::MessageId,
    memory::{Kind, Op, Scope},
    message::{MessageKind, NewMessage},
};
use serde::Deserialize;

fn insert(h: &Host, agent: &Agent, room: &Channel, scope: Scope, body: &str) {
    let id = MessageId::new(uuid::Uuid::new_v4().to_string());
    let message = NewMessage {
        root_id: id.clone(),
        id,
        channel_id: room.id.clone(),
        author_id: Author::Agent(agent.id.clone()),
        content: "合成の返答".to_owned(),
        skill_usage: None,
        attachments: vec![],
        kind: MessageKind::Chat,
        mentions: vec![],
        reply_to_id: None,
        depth: 0,
        delegation_id: None,
        created_at: 1_000_000,
    };
    let op = Op::Add { scope, kind: Kind::Episode, body: body.to_owned(), importance: 3, class: Default::default() };
    let (_, result) =
        h.repo().publish_with_memory(message, None, &[op]).unwrap_or_else(|error| panic!("合成の発言: {error:?}"));
    result.unwrap_or_else(|error| panic!("記憶操作: {error:?}"));
}

fn ids(h: &Host, query: &str) -> Vec<i64> {
    h.recall(&h.room, query)
        .episodes
        .lines()
        .map(|line| serde_json::from_str::<(i64, String)>(line).unwrap_or_else(|error| panic!("JSON 行: {error:?}")).0)
        .collect()
}

#[derive(Deserialize)]
struct Fixture {
    notes: Vec<String>,
    queries: Vec<(String, String, Option<i64>)>,
}

#[tokio::test]
async fn host_replays_frozen_queries() {
    let h = Host::new();
    let data: Fixture = serde_json::from_str(include_str!("queries.json")).unwrap();
    for note in data.notes {
        insert(&h, &h.manager, &h.room, Scope::Global, &note);
    }
    let (mut first, mut top3) = (0, 0);
    // 固定の正解は変えず、頻出語での取りこぼしと2文字での誤想起も個別に検出する。
    let mut missed = Vec::new();
    let mut unexpected = Vec::new();
    for (index, (_, query, expected)) in data.queries.into_iter().enumerate() {
        let got = ids(&h, &query);
        println!("host {} expected={expected:?} ids={got:?}", index + 1);
        if let Some(id) = expected {
            first += usize::from(got.first() == Some(&id));
            top3 += usize::from(got.contains(&id));
            if !got.contains(&id) {
                missed.push(index + 1);
            }
        } else if !got.is_empty() {
            unexpected.push((index + 1, got));
        }
    }
    let false_hits = unexpected.len();
    println!("host top1={first}/16 top3={top3}/16 false_hits={false_hits}/2");
    assert_eq!((first, top3, false_hits), (14, 14, 1));
    assert_eq!(missed, [15, 16]);
    assert_eq!(unexpected, [(18, vec![14])]);
}

#[tokio::test]
async fn small_corpus_keeps_the_first_query_hit_at_df_two_and_three() {
    let h = Host::new();
    let data: Fixture = serde_json::from_str(include_str!("queries.json")).unwrap();
    assert_eq!(data.notes.len(), 14);
    for note in data.notes {
        insert(&h, &h.manager, &h.room, Scope::Global, &note);
    }
    let (_, query, expected) = &data.queries[0];
    assert_eq!(*expected, Some(1));
    assert_eq!(ids(&h, query).first(), Some(&1)); // df = 2
    insert(&h, &h.manager, &h.room, Scope::Channel, "週次報告の提出期限は金曜日。");
    assert_eq!(ids(&h, query).first(), Some(&1)); // df = 3
}

#[tokio::test]
async fn boilerplate_alone_is_ignored_but_rare_pairs_can_cause_false_hits() {
    let h = Host::new();
    insert(
        &h,
        &h.manager,
        &h.room,
        Scope::Global,
        "設計レビューの予定を調べてください。よろしくお願いします。できれば丁寧にまとめてください。",
    );
    let queries = [
        "研究会の予定を教えて",
        "調べてください。",
        "あしたの天気と降水確率を比べてください。夕方から家族で散歩に出かけるので、傘を持つべきかどうか、できれば短い言葉で説明してください。よろしくお願いします。",
        "遠足の予定を調べてください。参加者の人数と出発時刻、帰りの交通手段を整理し、最後に忘れやすい持ち物を三つだけ挙げてください。できれば丁寧にまとめてください。",
        "週末に友人と作る料理の材料を確認してから、卵と牛乳を使わない方法を提案してもらえますか。予算は二千円です。買い物の順番をまとめてください。よろしくお願いします。",
        "こんにちは。商店街で古い絵本を探しています。図書館の休館日と書店の営業時間を調べてください。時間があれば近くの喫茶店までの道順もお願いします。",
    ];
    // 1件しかないと「予定」「丁寧」は df = 1 で残る。既知の誤想起を記録する。
    let hits: Vec<_> = queries.iter().map(|q| ids(&h, q)).collect();
    assert_eq!(hits, [vec![1], vec![], vec![], vec![1], vec![], vec![]]);
    for _ in 0..3 {
        insert(&h, &h.manager, &h.room, Scope::Global, "予定。丁寧。");
    }
    for query in queries {
        assert!(ids(&h, query).is_empty());
    }
    assert_eq!(ids(&h, "設計レビューをお願いします"), [1]);
}

#[tokio::test]
async fn foreign_and_other_channel_statistics_do_not_change_top_three() {
    let h = Host::new();
    for note in ["春季講習", "夏季講習", "冬季講習", "特別講習"] {
        insert(&h, &h.manager, &h.room, Scope::Global, note);
    }
    let query = "春季講習 夏季講習 冬季講習 特別講習";
    let before = ids(&h, query);
    assert_eq!(before, [4, 3, 2]);
    for _ in 0..32 {
        insert(&h, &h.worker, &h.room, Scope::Global, "特別講習 冬季講習 夏季講習");
    }
    assert_eq!(ids(&h, query), before);
    for _ in 0..32 {
        insert(&h, &h.manager, &h.other, Scope::Channel, "冬季講習 夏季講習");
    }
    assert_eq!(ids(&h, query), before);
    println!("before={before:?} after 32 foreign + 32 hidden={:?}", ids(&h, query));
}

#[tokio::test]
async fn two_character_words_recall_once_even_with_an_fts_hit() {
    let h = Host::new();
    insert(&h, &h.manager, &h.room, Scope::Channel, "予算とログの保存先");
    assert_eq!(ids(&h, "予算"), [1]);
    assert_eq!(ids(&h, "ログはどこ"), [1]);
    assert_eq!(ids(&h, "予算と予算、保存先"), [1]);
    assert!(ids(&h, "予算案").is_empty());
}

#[tokio::test]
async fn common_terms_and_their_four_character_context_are_not_enough() {
    let h = Host::new();
    insert(&h, &h.manager, &h.room, Scope::Global, "試験。の報告書は朱色");
    for _ in 0..3 {
        insert(&h, &h.manager, &h.room, Scope::Channel, "試験。報告書を作る");
    }
    for query in ["試験", "報告書", "の報告書", "報告書は"] {
        assert!(ids(&h, query).is_empty());
    }
    assert_eq!(ids(&h, "試験と朱色"), [1]);
}

#[tokio::test]
async fn hidden_pairs_neither_leak_nor_suppress_visible_results() {
    let h = Host::new();
    insert(&h, &h.manager, &h.room, Scope::Global, "期限");
    insert(&h, &h.worker, &h.room, Scope::Global, "期限、監査、図書館");
    insert(&h, &h.manager, &h.other, Scope::Channel, "期限、集計、映画館");
    assert!(ids(&h, "監査と集計").is_empty());
    assert_eq!(ids(&h, "期限と監査、集計、図書館、映画館"), [1]);
}

#[tokio::test]
async fn df_limit_uses_only_visible_episodes_and_does_not_round_up() {
    let h = Host::new();
    for _ in 0..4 {
        insert(&h, &h.manager, &h.room, Scope::Global, "夕食");
    }
    for _ in 0..49 {
        insert(&h, &h.manager, &h.room, Scope::Channel, "昼食");
    }
    insert(&h, &h.manager, &h.other, Scope::Channel, "朝食");
    insert(&h, &h.worker, &h.room, Scope::Global, "朝食");
    assert!(ids(&h, "夕食").is_empty()); // 53 × 0.075 = 3.975 < 4
    insert(&h, &h.manager, &h.room, Scope::Global, "朝食");
    assert_eq!(ids(&h, "夕食"), [4, 3, 2]); // 54 × 0.075 = 4.05 > 4
}

#[tokio::test]
async fn episode_budget_counts_json_escapes_after_df_filtering() {
    let h = Host::new();
    for term in ["夕食", "朝食", "昼食"] {
        insert(&h, &h.manager, &h.room, Scope::Global, &format!("{term}{}", "\"".repeat(298)));
    }
    let query = "夕食、朝食、昼食";
    assert_eq!(ids(&h, query), [3, 2]);
    assert!(h.recall(&h.room, query).episodes.chars().count() <= 1800);
}
