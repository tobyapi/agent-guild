//! 人格の確認: 容量ゲージ（保存前の設定で量る）・実声テスト（保存しない）・表現の豊かさ・表情の差分。

use std::time::Duration;

use guild_application::persona::VOICE_TEST_TIMEOUT;
use guild_application::AppError;
use guild_domain::agent::{ExpressionSlot, Permissions, Persona};
use guild_domain::backend::{BackendInfo, BackendStatus};
use guild_domain::prompt::{AuditionScene, SYSTEM_PROMPT_CAPACITY};
use guild_domain::voice::Expressiveness;

use crate::support::frames::ImageScript;
use crate::support::runtime::{ready_backend, reply, Script};
use crate::support::{input, TestApp};

/// 実声テストの作業場所の名前（フェイクのランタイムはここから相手を見分ける）
const AUDITION: &str = "audition";
/// 画像を描けると申告するバックエンド（TestApp の claude は申告しない）
const PAINTER: &str = "painter";

#[tokio::test]
async fn the_gauge_measures_the_draft_without_saving_it() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    app.channel("ロビー", &[&haru]);
    let gauge = |draft| app.services.persona.gauge(draft, Some(&haru.id)).unwrap();
    let plain = gauge(input("worker", "ハル"));
    assert_eq!(plain.limit, SYSTEM_PROMPT_CAPACITY);
    assert!(plain.used > 0 && plain.used < plain.limit && plain.persona < plain.used);

    let mut draft = input("worker", "ハル");
    draft.persona.instructions = "必ず根拠を添える。".repeat(20);
    draft.persona.address.first_person = "ぼく".to_owned();
    let heavier = gauge(draft.clone());
    assert!(heavier.used > plain.used && heavier.persona > plain.persona);
    assert_eq!(app.store.agents.lock()[0].persona, Persona::default(), "量るだけで保存しない");
    assert!(app.services.persona.gauge(draft.clone(), None).unwrap().used > 0, "新規でも量れる");

    // 編集の途中（長すぎる仕事ルール）でも止めずに、上限までで量る
    draft.persona.instructions = "字".repeat(9000);
    assert!(gauge(draft).used > heavier.used);
    app.services.global_instructions.set("共通のルール".repeat(50)).unwrap();
    assert!(gauge(input("worker", "ハル")).used > plain.used, "全員共通の指示も占有量に入る");
}

#[tokio::test]
async fn the_gauge_uses_the_lobby_row_and_the_head_tag_role_only_for_a_new_agent() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let lobby = app.channel("ロビー", &[&haru]);
    let gauge = |draft, id| app.services.persona.gauge(draft, id).unwrap().used;
    let saved = input("worker", "ハル");
    let mut toggled = saved.clone();
    toggled.can_delegate = !saved.can_delegate;
    assert_eq!(gauge(toggled.clone(), None), gauge(saved.clone(), None), "新規も下書きのスイッチでは量らない");
    let mut manager = saved.clone();
    manager.tags = input("manager", "ハル").tags;
    assert_ne!(gauge(manager, None), gauge(saved.clone(), None), "新規は先頭タグの役割の既定で量る");
    assert_eq!(
        gauge(toggled.clone(), Some(&haru.id)),
        gauge(saved.clone(), Some(&haru.id)),
        "保存済みの人はロビーの行で量る（編集画面のスイッチはロビーの役割を変えない）"
    );
    let before = gauge(saved.clone(), Some(&haru.id));
    app.services.channels.set_role(&lobby.id, &haru.id, Some("role-manager")).unwrap();
    assert_ne!(gauge(saved, Some(&haru.id)), before, "ロビーの役割を変えると量も変わる");
}

#[tokio::test]
async fn the_voice_test_asks_the_model_once_without_permissions_and_saves_nothing() {
    let app = TestApp::new();
    let mut draft = input("worker", "ハル");
    draft.persona.address.first_person = "わし".to_owned();
    let test = |scene| app.services.persona.voice_test(draft.clone(), scene);

    app.runtime.script(AUDITION, reply("  わしがハルじゃ。  "));
    assert_eq!(test(AuditionScene::Greeting).await.unwrap(), "わしがハルじゃ。");
    let request = app.runtime.requests_for(AUDITION).pop().unwrap();
    assert_eq!(request.permissions, Permissions::default(), "道具は何も渡さない");
    assert!(request.skills.is_empty() && request.readable_dirs.is_empty());
    assert!(request.system_prompt.contains("ハル") && request.system_prompt.contains("わし"));
    assert!(!request.system_prompt.contains("```tasks"), "仕事の書式は渡さない");
    assert!(app.store.agents.lock().is_empty() && app.store.messages.lock().is_empty(), "何も保存しない");

    app.runtime.script(AUDITION, reply("   "));
    assert!(matches!(test(AuditionScene::Report).await, Err(AppError::Runtime(_))), "空の返答");
    app.runtime.script(AUDITION, Script::Fail("壊れた".to_owned()));
    assert!(matches!(test(AuditionScene::Critique).await, Err(AppError::Runtime(message)) if message == "壊れた"));
    app.runtime.backends.lock()[0].status = BackendStatus::NeedsAuth;
    assert!(matches!(test(AuditionScene::Recovery).await, Err(AppError::Validation(_))), "使えないバックエンド");
    assert_eq!(app.runtime.requests_for(AUDITION).len(), 3);
}

#[tokio::test(start_paused = true)]
async fn the_voice_test_gives_up_when_no_answer_comes_back_in_time() {
    let app = TestApp::new();
    app.runtime.script(AUDITION, Script::Hang);
    let testing = app.services.persona.voice_test(input("worker", "ハル"), AuditionScene::Greeting);
    let (result, ()) = tokio::join!(testing, tokio::time::sleep(VOICE_TEST_TIMEOUT + Duration::from_secs(1)));
    assert!(matches!(result, Err(AppError::Runtime(_))));
    assert_eq!(app.runtime.cancelled.lock().len(), 1, "中断を頼む");
}

#[tokio::test]
async fn expressiveness_is_saved_and_changes_the_display_guide_of_the_next_run() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let room = app.channel("記録", &[&haru]);
    let settings = &app.services.global_instructions;
    assert_eq!(settings.expressiveness().unwrap(), Expressiveness::Standard);
    settings.set("共通のルール".to_owned()).unwrap();
    for (level, emote) in
        [(Expressiveness::Quiet, false), (Expressiveness::Rich, true), (Expressiveness::Standard, true)]
    {
        settings.set_expressiveness(level).unwrap();
        assert_eq!(settings.expressiveness().unwrap(), level);
        app.services.conversation.send_human_message(&room.id, "こんにちは", &[]).unwrap();
        app.settle().await;
        let request = app.runtime.requests_for(haru.id.as_str()).pop().unwrap();
        assert_eq!(request.system_prompt.contains(":emote["), emote, "{level:?}");
        assert!(request.system_prompt.contains("共通のルール"), "ほかの設定は消さない");
    }
}

#[tokio::test]
async fn expressions_are_set_one_by_one_or_drawn_as_one_sheet() {
    let app = TestApp::new();
    app.runtime.backends.lock().push(BackendInfo { frame_generation: true, ..ready_backend(PAINTER) });
    let haru = app.agent("worker", "ハル");
    let expressions = &app.services.expressions;
    let image = "data:image/png;base64,AAAA";

    let set = expressions.set(&haru.id, ExpressionSlot::Joy, Some(image)).unwrap();
    assert_eq!(set.get(&ExpressionSlot::Joy).map(String::as_str), Some(image));
    assert_eq!(app.events.expressions_changed.lock().as_slice(), std::slice::from_ref(&haru.id));
    let link = expressions.set(&haru.id, ExpressionSlot::Joy, Some("https://example.com/joy.png"));
    assert!(matches!(link, Err(AppError::Validation(_))), "画像のデータだけ");
    assert!(expressions.set(&haru.id, ExpressionSlot::Joy, None).unwrap().is_empty(), "消すと通常の表情に戻る");

    let drawn = expressions.generate(&haru.id, PAINTER).await.unwrap();
    assert_eq!(drawn.len(), ExpressionSlot::ALL.len());
    assert_eq!(expressions.get(&haru.id).unwrap(), drawn);
    let request = app.runtime.image_requests.lock().pop().unwrap();
    assert_eq!((request.backend.as_str(), request.system_prompt.as_str()), (PAINTER, ""));
    assert!(
        request.prompt.contains("\"ハル\"") && request.prompt.contains("🙂"),
        "絵文字のアバターは絵文字を見本にする"
    );
    assert!(request.output.ends_with("sheet.png") && request.skills.is_empty());

    assert!(matches!(expressions.generate(&haru.id, "claude").await, Err(AppError::Validation(_))), "描けない");
    app.runtime.image_scripts.lock().push_back(ImageScript::Fail("描けません".to_owned()));
    let failed = expressions.generate(&haru.id, PAINTER).await;
    assert!(matches!(failed, Err(AppError::Runtime(message)) if message == "描けません"));
    assert_eq!(expressions.get(&haru.id).unwrap(), drawn, "失敗しても前の表情は残る");
}
