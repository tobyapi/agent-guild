//! 自発活動の記録・枠の削除・編集の保存は、先に読んだ値のうち受け持たないものを書き戻さない: 読んだあとに保存された
//! 人間の編集（同意の取り消しなど）と、自発活動の記録が残る。

use guild_application::ports::AgentRepository;
use guild_domain::agent::{Agent, AgentInput};
use guild_domain::autonomy::AutonomyMode;
use guild_domain::backend::WINDOWS_BASH_OPTION;
use guild_domain::channel::Channel;
use guild_domain::frame::{CustomFrame, FrameArt};
use guild_domain::profile::Profile;

use crate::role_permissions::windows_claude;
use crate::support::{input, TestApp, STARTED_AT};

const MINUTE: i64 = 60_000;
/// 5分間隔 + 揺らぎの最大（59秒）を過ぎた時刻
const DUE: i64 = STARTED_AT + 6 * MINUTE;

/// 隔離なし Bash に同意していて、自発活動をするエージェントの入力
fn consented() -> AgentInput {
    let mut draft = input("worker", "ハル");
    draft.backend_options.insert(WINDOWS_BASH_OPTION.into(), true.into());
    draft.autonomy_enabled = true;
    draft.autonomy_interval_min = 5;
    draft
}

/// 同意を取り消し、名前と担当も変えた入力
fn revoked() -> AgentInput {
    let mut draft = consented();
    draft.backend_options.clear();
    draft.name = "ハルカ".to_owned();
    draft.role = "新しい担当".to_owned();
    draft
}

/// 発言が1つあるチャンネルにいる、同意済みのエージェント
fn app_with_haru() -> (TestApp, Agent, Channel) {
    let app = TestApp::new();
    *app.runtime.backends.lock() = vec![windows_claude()];
    let haru = app.services.agents.create(consented()).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(haru.backend_options[WINDOWS_BASH_OPTION], true);
    let lobby = app.channel("ロビー", &[&haru]);
    app.services.conversation.post_system(&lobby.id, "ようこそ").unwrap_or_else(|e| panic!("{e}"));
    (app, haru, lobby)
}

/// 次にエージェントを読んだ直後に、人間がこの内容で保存する
fn save_after_next_read(app: &TestApp, agent: &Agent, draft: AgentInput) {
    let (agents, id) = (app.services.agents.clone(), agent.id.clone());
    app.store.edit_in_between(move || {
        agents.update(&id, draft).unwrap_or_else(|e| panic!("{e}"));
    });
}

fn stored(app: &TestApp) -> Agent {
    app.store.agents.lock()[0].clone()
}

fn rose() -> CustomFrame {
    CustomFrame {
        id: "custom:rose".to_owned(),
        name: "薔薇".to_owned(),
        art: FrameArt::Svg { svg: "<svg/>".to_owned() },
        created_at: 1,
    }
}

fn assert_edit_is_kept(agent: &Agent) {
    assert!(!agent.backend_options.contains_key(WINDOWS_BASH_OPTION), "取り消した同意が戻った");
    assert_eq!((agent.name.as_str(), agent.role.as_str()), ("ハルカ", "新しい担当"));
}

#[tokio::test]
async fn a_consent_revoked_while_a_tick_queues_the_activity_stays_revoked() {
    let (app, haru, lobby) = app_with_haru();
    save_after_next_read(&app, &haru, revoked());
    assert_eq!(app.services.autonomy.tick(DUE).await, Ok(1));
    app.settle().await;

    let after = stored(&app);
    assert_edit_is_kept(&after);
    assert_eq!(after.last_autonomous_at, Some(DUE));
    assert_eq!(after.autonomy_seen_seq, app.messages(&lobby)[0].seq, "見た位置は進める");
    let ran = app.runtime.requests_for(haru.id.as_str());
    let consents: Vec<_> = ran.iter().map(|request| request.options.contains_key(WINDOWS_BASH_OPTION)).collect();
    assert_eq!(consents, [false], "積んだ1回は、取り消した同意なしで実行する");
}

#[tokio::test]
async fn a_consent_revoked_while_a_tick_finds_nothing_new_stays_revoked() {
    let (app, haru, _) = app_with_haru();
    assert_eq!(app.services.autonomy.tick(DUE).await, Ok(1));
    app.settle().await;
    let seen = stored(&app).autonomy_seen_seq;

    save_after_next_read(&app, &haru, revoked());
    let second = DUE + 6 * MINUTE;
    assert_eq!(app.services.autonomy.tick(second).await, Ok(0));
    let after = stored(&app);
    assert_edit_is_kept(&after);
    assert_eq!((after.last_autonomous_at, after.autonomy_seen_seq), (Some(second), seen), "予定だけ進める");
}

#[tokio::test]
async fn a_consent_revoked_while_running_now_stays_revoked() {
    let (app, haru, _) = app_with_haru();
    save_after_next_read(&app, &haru, revoked());
    app.services.autonomy.run_now(&haru.id).unwrap();
    app.settle().await;
    let after = stored(&app);
    assert_edit_is_kept(&after);
    assert!(after.last_autonomous_at.is_some());
}

#[tokio::test]
async fn a_mode_changed_during_a_tick_still_starts_the_watch_over() {
    let (app, haru, _) = app_with_haru();
    save_after_next_read(&app, &haru, AgentInput { autonomy_mode: AutonomyMode::Consolidate, ..consented() });
    assert_eq!(app.services.autonomy.tick(DUE).await, Ok(1));
    app.settle().await;
    let after = stored(&app);
    assert_eq!(after.autonomy_mode, AutonomyMode::Consolidate);
    assert_eq!((after.last_autonomous_at, after.autonomy_seen_seq), (Some(DUE), 0), "前の種類で見た位置は使わない");
}

#[tokio::test]
async fn deleting_a_frame_keeps_edits_saved_meanwhile_and_other_frames() {
    let (app, haru, _) = app_with_haru();
    let frame = rose();
    app.store.frames.lock().push(frame.clone());
    let wearing = |draft: AgentInput, id: &str| AgentInput { frame: id.to_owned(), ..draft };
    app.services.agents.update(&haru.id, wearing(consented(), &frame.id)).unwrap();
    let sora = app.services.agents.create(wearing(input("worker", "ソラ"), &frame.id)).unwrap();

    // 枠を消している間に、ハルは別の枠に変えて同意も取り消す。ソラは消える枠のまま
    save_after_next_read(&app, &haru, wearing(revoked(), "builtin:gears"));
    app.services.frames.delete(&frame.id).unwrap();

    let after = stored(&app);
    assert_edit_is_kept(&after);
    assert_eq!(after.frame, "builtin:gears", "別の枠に変えた人の選択は消さない");
    assert_eq!(app.store.agents.lock()[1], Agent { frame: String::new(), ..sora }, "枠のほかは変えない");
}

#[tokio::test]
async fn deleting_a_frame_keeps_a_profile_saved_meanwhile() {
    for (chosen, kept) in [("custom:rose", ""), ("builtin:gears", "builtin:gears")] {
        let (app, _, _) = app_with_haru();
        app.store.frames.lock().push(rose());
        let before = Profile { frame: rose().id, ..Profile::default() };
        app.store.profile.lock().replace(before.clone());
        // 枠を消している間（人間のプロフィールを読んだ直後か、その枠を外す直前）に、人間が名前と枠を変えて保存する
        let edited = Profile { name: "新しい名前".to_owned(), frame: chosen.to_owned(), ..before };
        let (store, saved) = (app.store.clone(), edited.clone());
        app.store.edit_in_between(move || {
            let later = store.clone();
            store.edit_in_between(move || *later.profile.lock() = Some(saved));
        });
        app.services.frames.delete(&rose().id).unwrap();
        let after = app.store.profile.lock().clone();
        assert_eq!(after, Some(Profile { frame: kept.to_owned(), ..edited }), "消した枠だけを外す: {chosen}");
    }
}

#[tokio::test]
async fn saving_an_edit_keeps_an_autonomous_run_recorded_meanwhile() {
    let (app, haru, _) = app_with_haru();
    let record = |seen: i64| {
        let (store, agent) = (app.store.clone(), haru.clone());
        app.store.edit_in_between(move || {
            store.record_autonomous_run(&agent, DUE, Some(seen)).unwrap_or_else(|e| panic!("{e}"));
        });
    };
    record(7);
    app.services.agents.update(&haru.id, revoked()).unwrap();
    let after = stored(&app);
    assert_edit_is_kept(&after);
    assert_eq!((after.last_autonomous_at, after.autonomy_seen_seq), (Some(DUE), 7), "記録は保つ");

    record(9);
    let consolidating = AgentInput { autonomy_mode: AutonomyMode::Consolidate, ..revoked() };
    app.services.agents.update(&haru.id, consolidating).unwrap();
    let after = stored(&app);
    assert_eq!((after.last_autonomous_at, after.autonomy_seen_seq), (Some(DUE), 0), "種類を変えたら見た位置は最初から");
}
