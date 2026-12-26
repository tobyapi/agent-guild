//! 案C 段3: チャンネルごとの役割をサイドバーで変える（set_role）。ほかのチャンネルと、エージェントの保存では変わらない。

use guild_application::AppError;
use guild_domain::agent::UnmentionedPolicy;
use guild_domain::channel::ChannelRole;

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
async fn an_agent_left_on_its_old_switches_answers_only_when_named_and_the_row_is_not_rewritten() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let lobby = app.channel("ロビー", &[&haru]);
    // 版14 の移行で、役割表にない肩書きの人へ前のスイッチを写した行
    let old = ChannelRole {
        agent_id: haru.id.clone(),
        role: None,
        unmentioned: UnmentionedPolicy::Lead,
        consultable: true,
        can_delegate: true,
        notify: true,
    };
    let stored = || app.store.channels.lock().iter().find(|c| c.id == lobby.id).unwrap().roles.clone();
    for channel in app.store.channels.lock().iter_mut().filter(|c| c.id == lobby.id) {
        channel.roles = vec![old.clone()];
    }

    app.services.conversation.send_human_message(&lobby.id, "おはよう", &[]).unwrap();
    app.settle().await;
    assert!(app.runtime.requests_for(haru.id.as_str()).is_empty(), "名前のない発言には返事しない");

    app.runtime.script(haru.id.as_str(), reply("はい"));
    app.services.conversation.send_human_message(&lobby.id, "@ハル どう？", &[]).unwrap();
    app.settle().await;
    assert_eq!(app.transcript(&lobby).last().unwrap(), "ハル: はい", "名前を呼べば返事する");
    let request = app.runtime.requests_for(haru.id.as_str()).pop().unwrap();
    assert!(!request.system_prompt.contains("## 割り振りのしかた"), "割り振りも通知も役割どおり（なし）");
    assert_eq!(stored(), [old], "行の保存値は書き換えない（版13 に戻すときのために残す）");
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

#[tokio::test]
async fn a_new_channel_copies_each_members_lobby_row() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let rika = app.agent("expert", "リカ");
    let lobby = app.services.channels.create_lobby("ロビー", "", &[]).unwrap();
    app.services.channels.set_role(&lobby.id, &haru.id, Some("role-manager")).unwrap();
    app.services.channels.set_role(&lobby.id, &rika.id, None).unwrap();
    let lobby = app.store.channels.lock().iter().find(|c| c.id == lobby.id).unwrap().clone();

    let room = app.channel("別室", &[]);
    for agent in [&haru, &rika] {
        assert_eq!(room.role_of(&agent.id), lobby.role_of(&agent.id), "{} はロビーの行を写す", agent.name);
    }
    let stored = app.store.channels.lock().iter().find(|c| c.id == room.id).unwrap().clone();
    assert_eq!(stored.roles, room.roles, "写した行が保存される");
}

#[tokio::test]
async fn a_new_agent_takes_the_role_of_its_head_tag_with_the_role_defaults() {
    let app = TestApp::new();
    let lobby = app.services.channels.create_lobby("ロビー", "", &[]).unwrap();
    let other = app.channel("別室", &[]);

    let mut draft = input("manager", "マオ");
    (draft.unmentioned, draft.consultable, draft.can_delegate) = (UnmentionedPolicy::Ignore, true, false);
    let mao = app.services.agents.create(draft).unwrap();
    let mut free = input("worker", "ソラ");
    free.tags = vec!["見習い".to_owned()];
    let sora = app.services.agents.create(free).unwrap();

    let channels = app.store.channels.lock().clone();
    for id in [&lobby.id, &other.id] {
        let channel = channels.iter().find(|c| &c.id == id).unwrap();
        let row = channel.role_of(&mao.id).expect("全チャンネルに行がある");
        assert_eq!(
            (row.role.as_deref(), row.unmentioned, row.consultable, row.can_delegate, row.notify),
            (Some("role-manager"), UnmentionedPolicy::Lead, false, true, true),
            "先頭タグの役割と、その役割の既定（保存したスイッチは読まない）"
        );
        let row = channel.role_of(&sora.id).expect("全チャンネルに行がある");
        assert_eq!(
            (row.role.as_deref(), row.unmentioned, row.consultable, row.can_delegate, row.notify),
            (None, UnmentionedPolicy::Ignore, false, false, false),
            "役割表にない先頭タグは役割なし"
        );
    }
}

#[tokio::test]
async fn a_member_missing_from_the_lobby_starts_a_new_channel_like_a_new_agent() {
    let app = TestApp::new();
    let lobby = app.services.channels.create_lobby("ロビー", "", &[]).unwrap();
    let mut draft = input("manager", "マオ");
    (draft.unmentioned, draft.consultable, draft.can_delegate) = (UnmentionedPolicy::Ignore, true, false);
    let mao = app.services.agents.create(draft).unwrap();
    for channel in app.store.channels.lock().iter_mut().filter(|c| c.id == lobby.id) {
        channel.roles.retain(|r| r.agent_id != mao.id);
    }

    let room = app.channel("別室", &[]);
    let row = room.role_of(&mao.id).expect("ロビーに行がなくても新しいチャンネルには行が入る");
    assert_eq!(row, &mao.new_channel_role(), "新しく作った人と同じ始まり方");
    assert_eq!(
        (row.role.as_deref(), row.unmentioned, row.consultable, row.can_delegate, row.notify),
        (Some("role-manager"), UnmentionedPolicy::Lead, false, true, true),
        "保存したスイッチではなく、先頭タグの役割の既定"
    );
}
