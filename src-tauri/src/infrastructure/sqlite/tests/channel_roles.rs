//! 版14 のチャンネルごとの役割: 移行で今の保存値をそのまま写す・初日は動きが変わらない・役割は1チャンネルずつ変わり、保存では変わらない。

use std::sync::Arc;

use guild_application::ports::{AgentRepository, ChannelRepository};
use guild_domain::agent::{assigned_channel_role, find_role_card, Agent, UnmentionedPolicy};
use guild_domain::author::MemberId;
use guild_domain::channel::Channel;
use guild_domain::ids::{AgentId, ChannelId};
use rusqlite::Connection;

use super::channels_messages::lobby;
use super::{input, memory, saved_agent};
use crate::infrastructure::sqlite::{
    agents, channel_roles, channels, schema, SqliteAgentRepository, SqliteChannelRepository,
};

fn agent(id: &str, template: &str, created_at: i64) -> Agent {
    Agent::new(AgentId::new(id), input(template, id), created_at)
}

fn room(id: &str) -> Channel {
    Channel { id: ChannelId::new(id), member_ids: vec![MemberId::Human], ..lobby() }
}

/// 版13 の DB に、表の既定と違う値の人・自由なタグの人・削除済みの人を入れる
fn version_13() -> (Connection, Vec<Agent>) {
    let conn = Connection::open_in_memory().unwrap();
    let all = fill_version_13(&conn);
    (conn, all)
}

pub(super) fn fill_version_13(conn: &Connection) -> Vec<Agent> {
    schema::create_v9(conn).unwrap();
    conn.execute_batch(schema::UPGRADE_V10).unwrap();
    schema::upgrade_v11(conn).unwrap();
    schema::upgrade_v12(conn).unwrap();
    schema::upgrade_v13(conn).unwrap();
    let mut boss = agent("boss", "manager", 0);
    boss.unmentioned = UnmentionedPolicy::Answer;
    boss.consultable = true;
    let mut worker = agent("w", "worker", 1);
    worker.unmentioned = UnmentionedPolicy::Ignore;
    worker.can_delegate = true;
    let mut free = agent("free", "expert", 2);
    free.tags = vec!["独自タグ".to_owned()];
    let mut gone = agent("gone", "manager", 3);
    gone.deleted_at = Some(9);
    let all = vec![boss, worker, free, gone];
    for a in &all {
        agents::insert_agent(conn, a).unwrap();
    }
    for id in ["c1", "c2"] {
        channels::insert_channel(conn, &room(id)).unwrap();
    }
    all
}

pub(super) fn count(conn: &Connection, sql: &str) -> i64 {
    conn.query_row(sql, [], |r| r.get(0)).unwrap()
}

#[test]
fn the_upgrade_copies_the_saved_values_to_every_channel_and_keeps_old_data() {
    let (conn, all) = version_13();
    let before: Vec<i64> = ["agents", "agent_tags", "channels", "channel_members"]
        .iter()
        .map(|t| count(&conn, &format!("SELECT count(*) FROM {t}")))
        .collect();
    schema::upgrade_v14(&conn).unwrap();
    assert_eq!(count(&conn, "PRAGMA user_version"), schema::VERSION);
    assert_eq!(count(&conn, "SELECT count(*) FROM channel_roles"), 6, "2 チャンネル × 削除されていない 3 人");
    assert_eq!(count(&conn, "SELECT count(*) FROM channel_roles WHERE agent_id='gone'"), 0);
    let after: Vec<i64> = ["agents", "agent_tags", "channels", "channel_members"]
        .iter()
        .map(|t| count(&conn, &format!("SELECT count(*) FROM {t}")))
        .collect();
    assert_eq!(before, after, "既存の表は消えない");
    for id in ["c1", "c2"] {
        let rows = channel_roles::read(&conn, &ChannelId::new(id)).unwrap();
        let mut channel = room(id);
        channel.roles = rows.clone();
        assert_eq!(rows.iter().map(|r| r.agent_id.as_str()).collect::<Vec<_>>(), ["boss", "w", "free"]);
        for a in all.iter().filter(|a| a.is_active()) {
            let (row, saved) = (channel.role_of(&a.id).unwrap(), a.behavior());
            assert_eq!(
                (row.unmentioned, row.consultable, row.can_delegate, row.notify),
                (saved.unmentioned, saved.consultable, saved.can_delegate, saved.notify),
                "{} の行には保存値を写す（版13 に戻すときの控え）",
                a.id.as_str()
            );
            assert_eq!(a.behavior_in(&channel), a.behavior_in(&room("empty")), "動きは役割の既定で、保存値は読まない");
        }
        assert_eq!((rows[0].role.as_deref(), rows[0].notify), (Some("role-manager"), true));
        assert_eq!(
            (rows[0].unmentioned, rows[0].consultable),
            (UnmentionedPolicy::Answer, true),
            "表の既定ではなく保存値"
        );
        assert_eq!(
            (rows[1].unmentioned, rows[1].can_delegate, rows[1].notify),
            (UnmentionedPolicy::Ignore, true, false)
        );
        assert_eq!(rows[2].role, None, "自由なタグは役割なし");
    }
}

#[test]
fn repositories_read_the_rows_and_saving_an_agent_keeps_every_channel_row() {
    let db: Arc<_> = memory();
    let mut worker = saved_agent(&db, "w", "w", 0);
    let channels = SqliteChannelRepository::new(db.clone());
    let mut c1 = room("c1");
    c1.roles = vec![worker.default_channel_role()];
    channels.insert(&c1).unwrap();
    channels.insert(&room("c2")).unwrap();
    assert_eq!(channels.get(&c1.id).unwrap().unwrap().roles, c1.roles);
    assert!(channels.get(&ChannelId::new("c2")).unwrap().unwrap().roles.is_empty(), "行がなければ空");

    // 1 チャンネルだけ役割を変える
    let manager = assigned_channel_role(worker.id.clone(), find_role_card("role-manager"));
    channels.set_role(&c1.id, &manager).unwrap();
    assert_eq!(channels.get(&c1.id).unwrap().unwrap().roles, vec![manager.clone()]);
    assert!(channels.get(&ChannelId::new("c2")).unwrap().unwrap().roles.is_empty(), "ほかのチャンネルは変わらない");

    // 保存（自発活動・枠の削除・編集画面）では行を書かない
    worker.unmentioned = UnmentionedPolicy::Ignore;
    worker.tags = vec!["独自タグ".to_owned()];
    SqliteAgentRepository::new(db.clone()).update(&worker).unwrap();
    assert_eq!(channels.get(&c1.id).unwrap().unwrap().roles, vec![manager], "保存してもチャンネルの役割は残る");
    assert!(channels.get(&ChannelId::new("c2")).unwrap().unwrap().roles.is_empty());

    // 新しいエージェントは全チャンネルに、先頭タグの役割の既定の行（保存したスイッチは読まない）
    let mut fresh = agent("x", "manager", 5);
    fresh.unmentioned = UnmentionedPolicy::Ignore;
    fresh.can_delegate = false;
    SqliteAgentRepository::new(db.clone()).insert(&fresh).unwrap();
    for channel in channels.list().unwrap() {
        let row = channel.role_of(&fresh.id).cloned();
        assert_eq!(row.as_ref(), Some(&fresh.new_channel_role()), "{}", channel.id.as_str());
        assert_ne!(row, Some(fresh.default_channel_role()), "保存値ではなく役割の既定");
        assert!(row.is_some_and(|row| row.can_delegate && row.role.as_deref() == Some("role-manager")));
    }
    channels.delete(&c1.id).unwrap();
    assert_eq!(db.with(|c| c.query_row("SELECT count(*) FROM channel_roles WHERE channel_id='c1'", [], |r| r.get::<_, i64>(0))).unwrap(), 0);
}

#[test]
fn deleting_an_agent_drops_its_rows_and_a_deleted_agent_never_gets_rows() {
    let db: Arc<_> = memory();
    let channels = SqliteChannelRepository::new(db.clone());
    channels.insert(&room("c1")).unwrap();
    channels.insert(&room("c2")).unwrap();
    let repo = SqliteAgentRepository::new(db.clone());
    let mut gone = saved_agent(&db, "gone", "gone", 0);
    let kept = saved_agent(&db, "kept", "kept", 1);
    let rows_of = |id: &str| {
        db.with(|c| c.query_row("SELECT count(*) FROM channel_roles WHERE agent_id=?1", [id], |r| r.get::<_, i64>(0)))
            .unwrap()
    };
    assert_eq!(rows_of("gone"), 2);
    repo.mark_deleted(&gone.id, 9).unwrap();
    assert_eq!(rows_of("gone"), 0, "削除すると全チャンネルから行が消える");
    // 枠の削除などで削除済みの人を保存しても、行はできない
    gone.deleted_at = Some(9);
    gone.frame.clear();
    repo.update(&gone).unwrap();
    assert_eq!(rows_of("gone"), 0, "削除済みの人には書かない");
    assert_eq!(rows_of("kept"), 2, "ほかの人の行は残る");
    for channel in channels.list().unwrap() {
        assert_eq!(channel.roles.iter().map(|r| r.agent_id.as_str()).collect::<Vec<_>>(), [kept.id.as_str()]);
    }
}
