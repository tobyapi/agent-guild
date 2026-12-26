//! 自発活動の記録・枠の削除・編集の保存は、先に読んだ設定を渡されても、受け持つ列だけを書く。

use std::sync::Arc;

use guild_application::ports::AgentRepository;
use guild_domain::agent::{Agent, PermissionKey};
use guild_domain::autonomy::AutonomyMode;
use guild_domain::backend::WINDOWS_BASH_OPTION;
use guild_domain::ids::{AgentId, ChannelId};
use serde_json::json;

use super::{input, memory};
use crate::infrastructure::sqlite::{Database, SqliteAgentRepository};

/// 既定と違う設定を持ち、隔離なし Bash に同意しているエージェントを保存する
fn consented(db: &Arc<Database>, id: &str, name: &str, frame: &str) -> Agent {
    let mut agent = Agent::new(AgentId::new(id), input("worker", name), 1);
    agent.backend_options = json!({ WINDOWS_BASH_OPTION: true, "effort": "high" }).as_object().cloned().unwrap();
    agent.permissions.run_commands = true;
    agent.explicit_permissions = vec![PermissionKey::RunCommands];
    agent.tags = vec!["作業者".to_owned(), "実装".to_owned()];
    agent.autonomy_channel_id = Some(ChannelId::new("c1"));
    agent.autonomy_seen_seq = 3;
    agent.last_autonomous_at = Some(50);
    agent.frame = frame.to_owned();
    SqliteAgentRepository::new(db.clone()).insert(&agent).unwrap();
    agent
}

/// 人間の編集: 同意と権限を取り消し、名前とタグを変えて保存する
fn revoke(repository: &SqliteAgentRepository, before: &Agent) -> Agent {
    let mut edited = before.clone();
    edited.backend_options.remove(WINDOWS_BASH_OPTION);
    edited.permissions.run_commands = false;
    edited.explicit_permissions.clear();
    edited.tags = vec!["専門家".to_owned()];
    edited.name = "ハルカ".to_owned();
    repository.update(&edited).unwrap();
    edited
}

#[test]
fn recording_a_run_writes_only_the_time_and_the_given_position() {
    let db = memory();
    let repository = SqliteAgentRepository::new(db.clone());
    let stale = consented(&db, "a1", "ハル", "");
    let other = consented(&db, "a2", "ソラ", "");
    let edited = revoke(&repository, &stale);

    repository.record_autonomous_run(&stale, 100, None).unwrap();
    let timed = Agent { last_autonomous_at: Some(100), ..edited };
    assert_eq!(repository.get(&stale.id).unwrap(), Some(timed.clone()), "位置がなければ時刻だけ");

    repository.record_autonomous_run(&stale, 200, Some(9)).unwrap();
    let seen = Agent { last_autonomous_at: Some(200), autonomy_seen_seq: 9, ..timed };
    assert_eq!(repository.get(&stale.id).unwrap(), Some(seen));
    assert_eq!(repository.get(&other.id).unwrap(), Some(other), "ほかの人は変えない");
}

#[test]
fn a_position_seen_under_another_mode_or_channel_is_not_recorded() {
    let db = memory();
    let repository = SqliteAgentRepository::new(db.clone());
    let stale = consented(&db, "a1", "ハル", "");
    let consolidating = Agent { autonomy_mode: AutonomyMode::Consolidate, autonomy_seen_seq: 0, ..stale.clone() };
    let anywhere = Agent { autonomy_channel_id: None, autonomy_seen_seq: 0, ..stale.clone() };
    for edited in [consolidating, anywhere.clone()] {
        repository.update(&edited).unwrap();
        repository.record_autonomous_run(&stale, 100, Some(9)).unwrap();
        assert_eq!(repository.get(&stale.id).unwrap(), Some(Agent { last_autonomous_at: Some(100), ..edited }));
    }
    // 投稿先が空のままなら「変わっていない」
    repository.record_autonomous_run(&anywhere, 200, Some(9)).unwrap();
    assert_eq!(repository.get(&stale.id).unwrap().map(|agent| agent.autonomy_seen_seq), Some(9));
}

#[test]
fn clearing_a_frame_changes_only_the_frame_of_those_still_wearing_it() {
    let db = memory();
    let repository = SqliteAgentRepository::new(db.clone());
    let wearer = consented(&db, "a1", "ハル", "custom:rose");
    let other = consented(&db, "a2", "ソラ", "builtin:gears");
    let none = consented(&db, "a3", "ナギ", "");

    repository.clear_frame("custom:rose").unwrap();
    assert_eq!(repository.list().unwrap(), vec![Agent { frame: String::new(), ..wearer }, other, none]);
}

#[test]
fn saving_an_edit_keeps_the_recorded_run_and_restarts_the_watch_only_for_another_target() {
    let db = memory();
    let repository = SqliteAgentRepository::new(db.clone());
    let stale = consented(&db, "a1", "ハル", "");
    repository.record_autonomous_run(&stale, 100, Some(9)).unwrap();

    let edited = revoke(&repository, &stale);
    let recorded = Agent { last_autonomous_at: Some(100), autonomy_seen_seq: 9, ..edited.clone() };
    assert_eq!(repository.get(&stale.id).unwrap(), Some(recorded), "先に読んだ時刻と位置を書き戻さない");

    let consolidating = Agent { autonomy_mode: AutonomyMode::Consolidate, ..edited.clone() };
    let elsewhere = Agent { autonomy_channel_id: Some(ChannelId::new("c2")), ..consolidating.clone() };
    let anywhere = Agent { autonomy_channel_id: None, ..consolidating.clone() };
    for changed in [consolidating, elsewhere, anywhere.clone()] {
        repository.update(&changed).unwrap();
        let expected = Agent { last_autonomous_at: Some(100), autonomy_seen_seq: 0, ..changed.clone() };
        assert_eq!(repository.get(&stale.id).unwrap(), Some(expected), "種類か投稿先を変えたら最初から");
        repository.record_autonomous_run(&changed, 100, Some(9)).unwrap();
    }
    // 投稿先が空のままなら「変わっていない」
    repository.update(&anywhere).unwrap();
    assert_eq!(repository.get(&stale.id).unwrap().map(|agent| agent.autonomy_seen_seq), Some(9));
}
