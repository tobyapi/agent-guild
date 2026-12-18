//! 自発活動の続き（design.md §10）: 再起動をまたぐ予定・変化がなければ空振りしない・記憶の棚卸し。

use guild_application::AppError;
use guild_domain::agent::Agent;
use guild_domain::autonomy::AutonomyMode;
use guild_domain::memory::{Class, Kind, NewCard};

use crate::support::runtime::reply;
use crate::support::{input, TestApp, STARTED_AT};

const MINUTE: i64 = 60_000;
/// 5分間隔 + 揺らぎの最大（59秒）を過ぎた時刻
const DUE: i64 = STARTED_AT + 6 * MINUTE;

fn autonomous(app: &TestApp, name: &str, mode: AutonomyMode) -> Agent {
    let mut worker = input("worker", name);
    worker.autonomy_enabled = true;
    worker.autonomy_interval_min = 5;
    worker.autonomy_mode = mode;
    app.services.agents.create(worker).unwrap_or_else(|e| panic!("{e}"))
}

fn stored(app: &TestApp, agent: &Agent) -> Agent {
    let agents = app.store.agents.lock();
    agents.iter().find(|a| a.id == agent.id).cloned().unwrap_or_else(|| panic!("{} がいません", agent.name))
}

fn remember(app: &TestApp, agent: &Agent, body: &str) {
    let card = NewCard {
        agent_id: Some(agent.id.clone()),
        channel_id: None,
        kind: Kind::Episode,
        class: Class::Scratch,
        importance: 2,
        body: body.to_owned(),
    };
    app.services.memory.add(card).unwrap_or_else(|e| panic!("{body}: {e}"));
}

#[tokio::test]
async fn the_schedule_and_the_watch_position_are_kept_with_the_agent() {
    let app = TestApp::new();
    let haru = autonomous(&app, "ハル", AutonomyMode::Activity);
    let lobby = app.channel("ロビー", &[&haru]);
    app.services.conversation.post_system(&lobby.id, "ようこそ").unwrap();
    assert_eq!(app.services.autonomy.tick(DUE).await, Ok(1));
    app.settle().await;

    // 再起動（起動時刻は同じ STARTED_AT から数え直す）。前回の時刻は保存されている
    let again = app.restart();
    assert_eq!(stored(&again, &haru).last_autonomous_at, Some(DUE));
    assert_eq!(again.services.autonomy.tick(DUE + 4 * MINUTE).await, Ok(0), "起動時刻からではなく、前回から数える");
    again.services.conversation.post_system(&lobby.id, "お知らせ").unwrap();
    assert_eq!(again.services.autonomy.tick(DUE + 6 * MINUTE).await, Ok(1));
    again.settle().await;
}

#[tokio::test]
async fn an_unchanged_channel_is_not_read_again() {
    let app = TestApp::new();
    let haru = autonomous(&app, "ハル", AutonomyMode::Activity);
    let lobby = app.channel("ロビー", &[&haru]);
    app.runtime.script(haru.id.as_str(), reply("気づいたことを書きます"));
    assert_eq!(app.services.autonomy.tick(DUE).await, Ok(1), "初回は発言がなくても動く");
    app.settle().await;
    assert_eq!(app.messages(&lobby).len(), 1);

    // 自分の投稿のほかに何も増えていなければ動かさない。予定だけ進める
    let second = DUE + 6 * MINUTE;
    assert_eq!(app.services.autonomy.tick(second).await, Ok(0));
    assert_eq!(stored(&app, &haru).last_autonomous_at, Some(second));
    assert_eq!(app.runtime.requests_for(haru.id.as_str()).len(), 1, "空振りの実行をしない");

    app.services.conversation.post_system(&lobby.id, "新しいメンバーが来ました").unwrap();
    assert_eq!(app.services.autonomy.tick(second + 6 * MINUTE).await, Ok(1), "変化があれば動く");
    app.settle().await;
    assert_eq!(app.services.autonomy.tick(second + 12 * MINUTE).await, Ok(0));

    // 「今すぐ」は変化がなくても動かす
    app.services.autonomy.run_now(&haru.id).unwrap();
    app.settle().await;
    assert_eq!(app.runtime.requests_for(haru.id.as_str()).len(), 3);
}

#[tokio::test]
async fn consolidation_waits_for_enough_new_fragments_and_shows_them() {
    let app = TestApp::new();
    let haru = autonomous(&app, "ハル", AutonomyMode::Consolidate);
    let lobby = app.channel("ロビー", &[&haru]);
    for body in ["集計は月初に行う", "集計の単位は件数", "期間は先月分"] {
        remember(&app, &haru, body);
    }
    assert_eq!(app.services.autonomy.tick(DUE).await, Ok(0), "まとめるほど溜まっていない");
    assert_eq!(stored(&app, &haru).last_autonomous_at, Some(DUE));

    remember(&app, &haru, "出典はダッシュボード");
    app.runtime.script(haru.id.as_str(), reply("断片を見直しました。"));
    let second = DUE + 6 * MINUTE;
    assert_eq!(app.services.autonomy.tick(second).await, Ok(1));
    app.settle().await;
    let request = &app.runtime.requests_for(haru.id.as_str())[0].prompt;
    assert!(request.contains("記憶の棚卸し"), "{request}");
    for body in ["集計は月初に行う", "出典はダッシュボード"] {
        assert!(request.contains(body), "{body}");
    }
    assert_eq!(app.transcript(&lobby), vec!["ハル: 断片を見直しました。"]);

    // 前回のあとに新しい断片が増えていなければ、同じ断片を読み直させない
    assert_eq!(app.services.autonomy.tick(second + 6 * MINUTE).await, Ok(0));
    assert_eq!(app.runtime.requests_for(haru.id.as_str()).len(), 1);
}

#[tokio::test]
async fn consolidating_now_needs_at_least_two_fragments() {
    let app = TestApp::new();
    let haru = autonomous(&app, "ハル", AutonomyMode::Consolidate);
    app.channel("ロビー", &[&haru]);
    remember(&app, &haru, "ひとつだけ");
    assert!(matches!(app.services.autonomy.run_now(&haru.id), Err(AppError::Validation(_))));
    remember(&app, &haru, "ふたつめ");
    app.services.autonomy.run_now(&haru.id).unwrap();
    app.settle().await;
    assert!(app.runtime.requests_for(haru.id.as_str())[0].prompt.contains("ひとつだけ"));
}

#[tokio::test]
async fn changing_the_mode_or_the_channel_starts_the_watch_over() {
    let app = TestApp::new();
    let haru = autonomous(&app, "ハル", AutonomyMode::Activity);
    let lobby = app.channel("ロビー", &[&haru]);
    app.services.conversation.post_system(&lobby.id, "ようこそ").unwrap();
    assert_eq!(app.services.autonomy.tick(DUE).await, Ok(1));
    app.settle().await;
    assert!(stored(&app, &haru).autonomy_seen_seq > 0);

    let mut edit = input("worker", "ハル");
    edit.autonomy_enabled = true;
    edit.autonomy_interval_min = 5;
    edit.autonomy_mode = AutonomyMode::Consolidate;
    app.services.agents.update(&haru.id, edit).unwrap();
    assert_eq!(stored(&app, &haru).autonomy_seen_seq, 0, "見た位置の意味が変わるので最初から");
    assert_eq!(stored(&app, &haru).last_autonomous_at, Some(DUE), "予定は保つ");
}
