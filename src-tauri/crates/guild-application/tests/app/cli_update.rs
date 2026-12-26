//! 更新ボタン: 合図のある AI の発言からだけ動き、結果がチャットに残り、完了したら同じボタンでは動かない。

use std::sync::Arc;

use guild_application::ports::RuntimeError;
use guild_application::AppError;
use guild_domain::author::Author;
use guild_domain::backend::{CliUpdate, CliUpdateStatus, UpdateSpec};
use guild_domain::channel::Channel;
use guild_domain::ids::MessageId;
use guild_domain::message::{Message, MessageKind};
use tokio::sync::Notify;

use crate::support::runtime::reply;
use crate::support::TestApp;

const BUTTON: &str = "更新できます\n\n```a2ui\n{\"component\":\"claude-update\"}\n```";

/// AI が text と返したチャンネル
#[allow(clippy::unwrap_used)]
async fn room_with(text: &str) -> (TestApp, Channel, Message) {
    let app = TestApp::new();
    for backend in app.runtime.backends.lock().iter_mut() {
        backend.setup.update = Some(UpdateSpec { cli: "Claude Code".into(), signal: "claude-update".into() });
    }
    let haru = app.agent("worker", "ハル");
    let room = app.channel("更新", &[&haru]);
    app.runtime.script(haru.id.as_str(), reply(text));
    app.services.conversation.send_human_message(&room.id, "更新して", &[]).unwrap();
    app.settle().await;
    let button = app.messages(&room).pop().unwrap();
    (app, room, button)
}

fn backend(app: &TestApp) -> String {
    app.runtime.backends.lock()[0].id.clone()
}

fn updated() -> Result<CliUpdate, RuntimeError> {
    Ok(CliUpdate::Updated { before: "2.1.319".into(), after: "2.1.358".into() })
}

#[tokio::test]
async fn the_result_is_posted_once_and_the_button_does_not_run_again() {
    for (result, status, text) in [
        (updated(), CliUpdateStatus::Updated, "Claude Code を更新しました（2.1.319 → 2.1.358）"),
        (
            Ok(CliUpdate::Latest { version: "2.1.358".into() }),
            CliUpdateStatus::Latest,
            "Claude Code はすでに最新です（2.1.358）",
        ),
    ] {
        let (app, room, button) = room_with(BUTTON).await;
        app.runtime.cli_updates.results.lock().push_back(result);
        let press = || app.services.conversation.update_backend_cli(&room.id, &button.id, "claude");
        assert_eq!(backend(&app), "claude");
        let report = press().await.unwrap();
        assert_eq!((report.status, report.message.as_str()), (status, text));
        let notice = app.messages(&room).pop().unwrap();
        assert_eq!(
            (notice.author_id, notice.kind, notice.content.as_str()),
            (Author::System, MessageKind::System, text)
        );
        assert_eq!((notice.reply_to_id, notice.root_id), (Some(button.id.clone()), button.root_id.clone()));

        assert!(matches!(press().await, Err(AppError::Validation(_))), "完了したボタンは動かない");
        assert_eq!(app.runtime.cli_updates.requests.lock().len(), 1);
    }
}

#[tokio::test]
async fn a_failure_is_posted_with_its_reason_and_can_be_retried() {
    let (app, room, button) = room_with(BUTTON).await;
    app.runtime.cli_updates.results.lock().extend([Err(RuntimeError::Failed("時間切れ".into())), updated()]);
    let press = || app.services.conversation.update_backend_cli(&room.id, &button.id, "claude");
    let failed = press().await.unwrap();
    assert_eq!(failed.status, CliUpdateStatus::Failed);
    let notice = app.messages(&room).pop().unwrap();
    assert_eq!(notice.content, "Claude Code を更新できませんでした: 時間切れ");
    assert!(notice.reply_to_id.is_none(), "完了の印は付けない");
    assert_eq!(press().await.unwrap().status, CliUpdateStatus::Updated);
}

#[tokio::test]
async fn a_busy_cli_and_a_second_press_do_not_start_or_post() {
    let (app, room, button) = room_with(BUTTON).await;
    app.runtime.cli_updates.results.lock().extend([Ok(CliUpdate::Busy), updated()]);
    let before = app.messages(&room).len();
    let press = || app.services.conversation.update_backend_cli(&room.id, &button.id, "claude");
    let busy = press().await.unwrap();
    assert_eq!(busy.status, CliUpdateStatus::Busy);
    assert!(busy.message.contains("作業中"), "{}", busy.message);
    assert_eq!(app.messages(&room).len(), before);

    let gate = Arc::new(Notify::new());
    *app.runtime.cli_updates.gate.lock() = Some(gate.clone());
    let second = async {
        let report = press().await.unwrap();
        gate.notify_one();
        report
    };
    let (first, second) = tokio::join!(press(), second);
    assert_eq!((first.unwrap().status, second.status), (CliUpdateStatus::Updated, CliUpdateStatus::Busy));
    assert_eq!(app.runtime.cli_updates.requests.lock().len(), 2);
}

#[tokio::test]
async fn only_an_agents_message_with_the_signal_can_start_an_update() {
    let (app, room, plain) = room_with("ボタンのない返事").await;
    let conversation = &app.services.conversation;
    let human = conversation.send_human_message(&room.id, BUTTON, &[]).unwrap();
    app.settle().await;
    for id in [plain.id, human.id, MessageId::new("missing")] {
        let refused = conversation.update_backend_cli(&room.id, &id, "claude").await;
        assert!(matches!(refused, Err(AppError::Validation(_))));
    }

    let (app, room, button) = room_with(BUTTON).await;
    let elsewhere = app.channel("別", &[]);
    let conversation = &app.services.conversation;
    assert!(conversation.update_backend_cli(&elsewhere.id, &button.id, "claude").await.is_err());
    assert!(conversation.update_backend_cli(&room.id, &button.id, "unknown").await.is_err());
    app.runtime.backends.lock()[0].setup.update = None;
    assert!(conversation.update_backend_cli(&room.id, &button.id, "claude").await.is_err());
    assert!(app.runtime.cli_updates.requests.lock().is_empty());
}
