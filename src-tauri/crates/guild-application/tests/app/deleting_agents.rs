//! エージェントの削除の途中に届いた仕事: 積まれても動かさない。

use std::time::Duration;

use guild_domain::author::MemberId;
use guild_domain::conversation::JobSpec;

use crate::support::TestApp;

#[tokio::test]
async fn work_that_arrives_while_an_agent_is_being_deleted_never_runs() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let lobby = app.channel("ロビー", &[&haru]);
    let mut deleting = Box::pin(app.services.agents.delete(&haru.id));
    // 待機と実行の取り消しを頼んだところ（最初の待ち）で、削除を止めておく
    tokio::select! {
        biased;
        done = &mut deleting => panic!("途中で待つはず: {done:?}"),
        () = std::future::ready(()) => {}
    }
    // SQLite のメンバーは削除されていない全員なので、メンバーから外れたことには頼らない
    let member = MemberId::Agent(haru.id.clone());
    for channel in app.store.channels.lock().iter_mut().filter(|channel| !channel.has_member(&member)) {
        channel.member_ids.push(member.clone());
    }
    app.services.conversation.send_human_message(&lobby.id, "@ハル お願い", &[]).unwrap();
    // 削除の前に振り分けが済んでいて、あとから積まれた仕事
    app.services.conversation.enqueue(vec![JobSpec::autonomous(haru.id.clone(), lobby.id.clone())]);
    tokio::time::sleep(Duration::from_millis(20)).await;

    deleting.await.unwrap();
    app.settle().await;
    assert!(app.runtime.requests_for(haru.id.as_str()).is_empty(), "削除の途中に積まれた仕事は動かさない");
    let transcript = app.transcript(&lobby);
    assert!(transcript[1].starts_with("システム: いま返答できるエージェントがいません"), "{transcript:?}");
    assert_eq!(transcript.len(), 2, "{transcript:?}");
}
