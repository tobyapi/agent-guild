//! 会話の一連の流れ（design.md §7）: 人間 → 作業者 → レビュアーへの相談 → 回答 → 作業者に戻る。

use std::path::PathBuf;

use guild_domain::activity::ActivityState;
use guild_domain::agent::retired_role_texts;
use guild_domain::channel::ChannelRole;

use crate::support::runtime::{reply, Script};
use crate::support::TestApp;

#[tokio::test]
async fn a_consultation_goes_to_the_expert_and_comes_back() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let logica = app.agent("expert", "ロジカ");
    let lobby = app.channel("ロビー", &[&haru]);
    app.runtime.script(haru.id.as_str(), reply("3案です。@ロジカ 見てもらえますか？"));
    app.runtime.script(logica.id.as_str(), reply("ロジカ: ⚠️ 要修正 3案目が曖昧です。@ハル"));
    app.runtime.script(haru.id.as_str(), reply("直しました。"));

    app.services.conversation.send_human_message(&lobby.id, "勉強会のテーマを考えて", &[]).unwrap();
    app.settle().await;

    assert_eq!(
        app.transcript(&lobby),
        vec![
            "人間: 勉強会のテーマを考えて",
            "ハル: 3案です。@ロジカ 見てもらえますか？",
            "システム: ロジカ がチャンネルに参加しました",
            "ロジカ: ⚠️ 要修正 3案目が曖昧です。@ハル",
            "ハル: 直しました。",
        ]
    );
    let messages = app.messages(&lobby);
    assert!(messages.iter().all(|m| m.root_id == messages[0].id), "全員が同じ起点");
    assert_eq!(messages.iter().map(|m| m.depth).collect::<Vec<_>>(), vec![0, 1, 1, 2, 3]);
    assert_eq!(messages[3].reply_to_id, Some(messages[1].id.clone()));

    let consult = &app.runtime.requests_for(logica.id.as_str())[0];
    let haru_work = PathBuf::from("/ws").join(haru.id.as_str()).join("work");
    assert_eq!(consult.readable_dirs, vec![haru_work]);
    assert!(consult.prompt.contains("これは ハル からの相談です"));
    assert!(
        consult.permissions.write_files && !consult.permissions.write_anywhere,
        "レビュアーは作業フォルダにだけ書く"
    );
    let back = &app.runtime.requests_for(haru.id.as_str())[1];
    assert!(back.prompt.contains("# 相談の結果が届きました"));
    assert!(back.prompt.contains("⚠️ 要修正"));
    assert_eq!(app.events.messages.lock().len(), 5, "人間の発言も message-created で流れる");
    assert_eq!(app.services.conversation.activity(), ActivityState::default());
}

#[tokio::test]
async fn a_conversation_completes_more_than_thirty_round_trips() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let logica = app.agent("expert", "ロジカ");
    let lobby = app.channel("ロビー", &[&haru, &logica]);
    for _ in 0..31 {
        app.runtime.script(haru.id.as_str(), reply("@ロジカ 確認して"));
        app.runtime.script(logica.id.as_str(), reply("確認しました"));
    }
    app.runtime.script(haru.id.as_str(), reply("これで完了です"));

    let origin = app.services.conversation.send_human_message(&lobby.id, "進めて", &[]).unwrap();
    app.settle().await;

    let messages = app.messages(&lobby);
    assert_eq!(messages.iter().map(|message| message.depth).collect::<Vec<_>>(), (0..=63).collect::<Vec<_>>());
    assert!(messages.iter().all(|message| message.root_id == origin.id));
    assert_eq!(messages.last().unwrap().content, "これで完了です");
    assert_eq!(app.runtime.requests_for(haru.id.as_str()).len(), 32);
    assert_eq!(app.runtime.requests_for(logica.id.as_str()).len(), 31);
}

#[tokio::test]
async fn a_silent_consultant_hands_the_turn_back_with_a_note() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let logica = app.agent("expert", "ロジカ");
    let lobby = app.channel("ロビー", &[&haru, &logica]);
    app.runtime.script(haru.id.as_str(), reply("@ロジカ 確認して"));
    app.runtime.script(logica.id.as_str(), reply("[PASS]"));
    app.runtime.script(haru.id.as_str(), reply("このまま進めます"));

    app.services.conversation.send_human_message(&lobby.id, "進めて", &[]).unwrap();
    app.settle().await;

    assert_eq!(app.transcript(&lobby), vec!["人間: 進めて", "ハル: @ロジカ 確認して", "ハル: このまま進めます"]);
    let back = &app.runtime.requests_for(haru.id.as_str())[1];
    assert!(back.prompt.contains("# 注記\n- ロジカ は回答しませんでした"));
}

#[tokio::test]
async fn a_failed_consultation_leaves_an_error_and_returns_with_a_note() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let logica = app.agent("expert", "ロジカ");
    let lobby = app.channel("ロビー", &[&haru, &logica]);
    app.runtime.script(haru.id.as_str(), reply("@ロジカ 見て"));
    app.runtime.script(logica.id.as_str(), Script::Fail("Claude の認証がありません".to_owned()));
    app.runtime.script(haru.id.as_str(), reply("あとで聞き直します"));

    app.services.conversation.send_human_message(&lobby.id, "お願い", &[]).unwrap();
    app.settle().await;

    assert_eq!(
        app.transcript(&lobby),
        vec!["人間: お願い", "ハル: @ロジカ 見て", "ロジカ: Claude の認証がありません", "ハル: あとで聞き直します"]
    );
    assert_eq!(app.messages(&lobby)[2].kind, guild_domain::message::MessageKind::Error);
    assert!(app.runtime.requests_for(haru.id.as_str())[1].prompt.contains("ロジカ は失敗しました"));
}

#[tokio::test]
async fn a_timed_out_job_posts_the_error_and_releases_the_lane() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let lobby = app.channel("ロビー", &[&haru]);
    let reason = "時間切れで実行を中断しました（30分）";
    app.runtime.script(haru.id.as_str(), Script::Fail(reason.to_owned()));
    app.runtime.script(haru.id.as_str(), reply("次の依頼に返答しました"));

    app.services.conversation.send_human_message(&lobby.id, "最初の依頼", &[]).unwrap();
    app.settle().await;
    app.services.conversation.send_human_message(&lobby.id, "次の依頼", &[]).unwrap();
    app.settle().await;

    let messages = app.messages(&lobby);
    assert_eq!(messages[1].kind, guild_domain::message::MessageKind::Error);
    assert_eq!(messages[1].content, reason);
    assert_eq!(messages[1].author_id, guild_domain::author::Author::Agent(haru.id));
    assert_eq!(messages.last().unwrap().content, "次の依頼に返答しました");
    assert_eq!(app.services.conversation.activity(), ActivityState::default());
}

#[tokio::test]
async fn an_unmentioned_message_goes_to_one_worker_and_the_human_picks_the_next_one_with_a_mention() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let logica = app.agent("expert", "ロジカ");
    let sora = app.agent("worker", "ソラ");
    let lobby = app.channel("ロビー", &[&sora, &logica, &haru]);
    app.runtime.script(haru.id.as_str(), reply("ハルです"));
    app.runtime.script(sora.id.as_str(), reply("ソラだ"));

    app.services.conversation.send_human_message(&lobby.id, "おはよう", &[]).unwrap();
    app.settle().await;

    assert_eq!(
        app.transcript(&lobby),
        vec!["人間: おはよう", "ハル: ハルです"],
        "記録がなければ作成が一番古い 1 人だけ"
    );
    assert!(app.runtime.requests_for(logica.id.as_str()).is_empty(), "作業者がいればレビュアーは答えない");

    app.services.conversation.send_human_message(&lobby.id, "@ソラ どう？", &[]).unwrap();
    app.settle().await;
    app.runtime.script(sora.id.as_str(), reply("またソラだ"));
    app.services.conversation.send_human_message(&lobby.id, "じゃあ次", &[]).unwrap();
    app.settle().await;
    assert_eq!(app.transcript(&lobby).last().unwrap(), "ソラ: またソラだ", "人間に直接返した一番新しい人が窓口になる");
    assert_eq!(app.runtime.requests_for(haru.id.as_str()).len(), 1);
}

#[tokio::test]
async fn says_so_when_no_backend_is_ready() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let lobby = app.channel("ロビー", &[&haru]);
    app.runtime.backends.lock().clear();

    app.services.conversation.send_human_message(&lobby.id, "だれか", &[]).unwrap();
    app.settle().await;

    let last = app.transcript(&lobby).pop().unwrap_or_default();
    assert!(last.starts_with("システム: いま返答できるエージェントがいません"), "{last}");
}

/// 1.0.34 までの発案者（先頭タグ・行・担当の書き出しが残っている人）は役割なしとして動き、残した値は書き換えない
#[tokio::test]
async fn a_former_ideator_answers_only_when_named_and_keeps_its_saved_values() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let former = app.agent("worker", "ヒラメ");
    let duty = retired_role_texts().remove(0);
    for agent in app.store.agents.lock().iter_mut().filter(|agent| agent.id == former.id) {
        agent.tags = vec!["発案者".to_owned()];
        agent.role = duty.clone();
        agent.permissions.write_anywhere = false;
    }
    let lobby = app.channel("ロビー", &[&haru, &former]);
    for channel in app.store.channels.lock().iter_mut().filter(|channel| channel.id == lobby.id) {
        channel.roles = vec![ChannelRole { role: Some("role-ideator".to_owned()), ..former.default_channel_role() }];
    }
    let saved = || (app.store.agents.lock().clone(), app.store.channels.lock().clone());
    let before = saved();
    app.runtime.script(haru.id.as_str(), reply("調べて試します。"));
    app.services.conversation.send_human_message(&lobby.id, "進めて", &[]).unwrap();
    app.settle().await;
    assert!(app.runtime.requests_for(former.id.as_str()).is_empty(), "名前のない発言には返事しない");
    let worker_prompt = app.runtime.requests_for(haru.id.as_str())[0].system_prompt.clone();
    assert!(!worker_prompt.contains("- @ヒラメ: "), "相談相手の一覧には出ない");
    assert!(worker_prompt.contains("- @ヒラメ（役割: なし／"));

    app.runtime.script(former.id.as_str(), reply("3案です。"));
    app.services.conversation.send_human_message(&lobby.id, "@ヒラメ 案を出して", &[]).unwrap();
    app.settle().await;
    let requests = app.runtime.requests_for(former.id.as_str());
    assert_eq!(requests.len(), 1, "名前を呼べば返事する");
    assert!(requests[0].system_prompt.contains("- 役割: なし\n") && !requests[0].system_prompt.contains(&duty));
    assert_eq!(requests[0].permissions, before.0.iter().find(|agent| agent.id == former.id).unwrap().permissions);
    assert_eq!(saved().0, before.0, "本人の保存値は変えない");
    assert_eq!(saved().1[0].roles, before.1[0].roles, "行も書き換えない");
}
