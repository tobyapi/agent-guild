//! 案C 段3: チャンネルごとの役割をサイドバーで変える（set_role）。ほかのチャンネルと、エージェントの保存では変わらない。

use guild_application::AppError;
use guild_domain::agent::UnmentionedPolicy;

use crate::support::runtime::reply;
use crate::support::{input, TestApp};

#[tokio::test]
async fn setting_a_role_changes_only_that_channel_and_uses_the_role_defaults() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let lobby = app.channel("ロビー", &[&haru]);
    let other = app.channel("別室", &[&haru]);
    let before = app.services.channels.set_role(&other.id, &haru.id, Some("role-worker")).unwrap();

    let changed = app.services.channels.set_role(&lobby.id, &haru.id, Some("role-manager")).unwrap();
    let row = changed.role_of(&haru.id).unwrap();
    assert_eq!(row.role.as_deref(), Some("role-manager"));
    assert_eq!(
        (row.unmentioned, row.consultable, row.can_delegate, row.notify),
        (UnmentionedPolicy::Lead, false, true, true),
        "スイッチと通知はマネージャーの既定"
    );
    let stored = app.store.channels.lock().iter().find(|c| c.id == other.id).unwrap().clone();
    assert_eq!(stored.role_of(&haru.id), before.role_of(&haru.id), "ほかのチャンネルは変わらない");

    let none = app.services.channels.set_role(&lobby.id, &haru.id, None).unwrap();
    let row = none.role_of(&haru.id).expect("役割なしも行で残す（消すと本人の既定に戻る）");
    assert_eq!(
        (row.role.as_deref(), row.unmentioned, row.consultable, row.can_delegate, row.notify),
        (None, UnmentionedPolicy::Ignore, false, false, false)
    );
    assert!(matches!(
        app.services.channels.set_role(&lobby.id, &haru.id, Some("role-boss")),
        Err(AppError::Validation(_))
    ));
}

#[tokio::test]
async fn an_agent_without_a_role_answers_only_when_named() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let lobby = app.channel("ロビー", &[&haru]);
    app.services.channels.set_role(&lobby.id, &haru.id, None).unwrap();

    app.services.conversation.send_human_message(&lobby.id, "おはよう", &[]).unwrap();
    app.settle().await;
    assert!(app.runtime.requests_for(haru.id.as_str()).is_empty(), "名前のない発言には返事しない");

    app.runtime.script(haru.id.as_str(), reply("はい"));
    app.services.conversation.send_human_message(&lobby.id, "@ハル どう？", &[]).unwrap();
    app.settle().await;
    assert_eq!(app.transcript(&lobby).last().unwrap(), "ハル: はい", "名前を呼べば返事する");
}

#[tokio::test]
async fn saving_the_agent_keeps_the_roles_of_every_channel() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let lobby = app.channel("ロビー", &[&haru]);
    let other = app.channel("別室", &[&haru]);
    app.services.channels.set_role(&lobby.id, &haru.id, Some("role-expert")).unwrap();
    app.services.channels.set_role(&other.id, &haru.id, None).unwrap();
    let rows = || app.store.channels.lock().iter().map(|c| c.role_of(&haru.id).cloned()).collect::<Vec<_>>();
    let before = rows();

    let mut edited = input("manager", "ハル");
    edited.unmentioned = UnmentionedPolicy::Lead;
    app.services.agents.update(&haru.id, edited).unwrap();
    assert_eq!(rows(), before, "編集画面の保存（タグやスイッチの変更）でもチャンネルの役割は残る");

    app.services.agents.delete(&haru.id).await.unwrap();
    assert!(rows().iter().all(Option::is_none), "削除すると行が消える");
    assert!(matches!(
        app.services.channels.set_role(&lobby.id, &haru.id, Some("role-worker")),
        Err(AppError::NotFound(_))
    ));
}
