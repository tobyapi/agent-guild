//! リアクション札: 人間が発言に1クリックで返す相槌と、エージェントの相槌が対象の発言に付くこと。振り分けは起こさない。

use guild_application::AppError;
use guild_domain::author::MemberId;
use guild_domain::ids::MessageId;

use crate::support::runtime::reply;
use crate::support::TestApp;

#[tokio::test]
async fn a_human_reaction_is_shown_on_the_message_without_waking_anyone() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let room = app.channel("記録", &[&haru]);
    app.runtime.script(haru.id.as_str(), reply("調べました"));
    app.services.conversation.send_human_message(&room.id, "お願い", &[]).unwrap();
    app.settle().await;
    let answer = app.messages(&room).pop().unwrap();
    let runs = app.runtime.requests_for(haru.id.as_str()).len();
    let react = |emoji| app.services.conversation.react(&answer.id, emoji);

    let liked = react(Some("👍")).unwrap();
    assert_eq!(liked.reactions.len(), 1);
    assert_eq!((&liked.reactions[0].actor_id, liked.reactions[0].emoji.as_str()), (&MemberId::Human, "👍"));
    let changed = react(Some("🎉")).unwrap();
    assert_eq!(changed.reactions.len(), 1, "同じ発言には1つだけ");
    assert_eq!(changed.reactions[0].emoji, "🎉");
    assert_eq!(app.events.updated_messages.lock().len(), 2, "付けるたびに画面へ知らせる");
    app.settle().await;
    assert_eq!(app.runtime.requests_for(haru.id.as_str()).len(), runs, "振り分けは起こさない");
    assert_eq!(app.messages(&room).len(), 2, "発言は増えない");

    assert!(react(None).unwrap().reactions.is_empty(), "外せる");
    assert!(matches!(react(Some("漢")), Err(AppError::Validation(_))), "一覧にある絵文字だけ");
    let missing = app.services.conversation.react(&MessageId::new("missing"), Some("👍"));
    assert!(matches!(missing, Err(AppError::NotFound(_))));
}

#[tokio::test]
async fn an_agents_reaction_lands_on_the_message_it_answers() {
    let app = TestApp::new();
    let logica = app.agent("expert", "ロジカ");
    let room = app.channel("相談", &[&logica]);
    app.runtime.script(logica.id.as_str(), reply("[PASS:react=👀 note=\"あとで見ます\"]"));
    app.services.conversation.send_human_message(&room.id, "@ロジカ 確認して", &[]).unwrap();
    app.settle().await;

    let messages = app.messages(&room);
    assert_eq!(messages.len(), 1, "相槌は発言を増やさない");
    let reaction = &messages[0].reactions[0];
    assert_eq!(reaction.actor_id, MemberId::Agent(logica.id.clone()));
    assert_eq!((reaction.emoji.as_str(), reaction.note.as_deref()), ("👀", Some("あとで見ます")));
    let updated = app.events.updated_messages.lock();
    assert_eq!(updated.len(), 1);
    assert_eq!((&updated[0].id, updated[0].reactions.len()), (&messages[0].id, 1));
}
