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
    let op = Op::Add { scope, kind: Kind::Episode, body: body.to_owned(), importance: 3 };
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
    let (mut first, mut top3, mut false_hits) = (0, 0, 0);
    for (_, query, expected) in data.queries {
        let got = ids(&h, &query);
        println!("host {query} expected={expected:?} ids={got:?}");
        if let Some(id) = expected {
            first += usize::from(got.first() == Some(&id));
            top3 += usize::from(got.contains(&id));
        } else {
            false_hits += usize::from(!got.is_empty());
        }
    }
    println!("host top1={first}/16 top3={top3}/16 false_hits={false_hits}/2");
    assert_eq!((first, top3, false_hits), (10, 10, 0));
}

#[tokio::test]
async fn long_unrelated_requests_do_not_recall_boilerplate_even_for_one_hit() {
    let h = Host::new();
    insert(
        &h,
        &h.manager,
        &h.room,
        Scope::Global,
        "設計レビューの予定を調べてください。よろしくお願いします。できれば丁寧にまとめてください。",
    );
    for query in [
        "研究会の予定を教えて",
        "調べてください。",
        "あしたの天気と降水確率を比べてください。夕方から家族で散歩に出かけるので、傘を持つべきかどうか、できれば短い言葉で説明してください。よろしくお願いします。",
        "遠足の予定を調べてください。参加者の人数と出発時刻、帰りの交通手段を整理し、最後に忘れやすい持ち物を三つだけ挙げてください。できれば丁寧にまとめてください。",
        "週末に友人と作る料理の材料を確認してから、卵と牛乳を使わない方法を提案してもらえますか。予算は二千円です。買い物の順番をまとめてください。よろしくお願いします。",
        "こんにちは。商店街で古い絵本を探しています。図書館の休館日と書店の営業時間を調べてください。時間があれば近くの喫茶店までの道順もお願いします。",
    ] {
        println!("negative chars={} ids={:?}",query.chars().count(),ids(&h,query));
        assert!(ids(&h,query).is_empty(),"{query}");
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
