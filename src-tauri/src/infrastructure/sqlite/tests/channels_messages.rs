//! チャンネル（メンバーの順序・追加・除外・削除）と発言（seq とページング）の往復。

use guild_application::ports::{ChannelRepository, MessageFilter, MessageRepository};
use guild_domain::attachment::Attachment;
use guild_domain::author::{Author, MemberId};
use guild_domain::channel::Channel;
use guild_domain::ids::{AgentId, AttachmentId, ChannelId, MessageId};
use guild_domain::message::{MessageKind, NewMessage};

use super::memory;
use crate::infrastructure::sqlite::{SqliteChannelRepository, SqliteMessageRepository};

pub(super) fn member_database() -> std::sync::Arc<crate::infrastructure::sqlite::Database> {
    let db = memory();
    add_agents(&db);
    db
}
pub(super) fn add_agents(db: &std::sync::Arc<crate::infrastructure::sqlite::Database>) {
    for id in ["a", "b", "c"] {
        super::saved_agent(db, id, id, 0);
    }
}
pub(super) fn add_root(db: &std::sync::Arc<crate::infrastructure::sqlite::Database>) {
    db.with(|c| {
        c.execute(
            "INSERT INTO messages (id,channel_id,author_id,content,kind,root_id,depth,created_at)
        VALUES ('m0','c1','me','','chat','m0',0,0)",
            [],
        )
    })
    .unwrap();
}

pub(super) fn lobby() -> Channel {
    Channel {
        history_after_seq: 0,
        guard_old_roots: false,
        is_lobby: false,
        id: ChannelId::new("c1"),
        name: "ロビー".to_owned(),
        topic: "雑談".to_owned(),
        icon: String::new(),
        member_ids: vec![MemberId::Human, MemberId::Agent(AgentId::new("b")), MemberId::Agent(AgentId::new("a"))],
        roles: Vec::new(),
        created_at: 1,
    }
}

pub(super) fn new_message(id: &str, content: &str) -> NewMessage {
    NewMessage {
        id: MessageId::new(id),
        channel_id: ChannelId::new("c1"),
        author_id: Author::Agent(AgentId::new("a")),
        content: content.to_owned(),
        skill_usage: None,
        attachments: vec![Attachment {
            id: AttachmentId::new(format!("{id}-a1")),
            name: "screen.png".to_owned(),
            media_type: "image/png".to_owned(),
            size: 3,
        }],
        kind: MessageKind::Chat,
        mentions: vec![AgentId::new("b")],
        reply_to_id: Some(MessageId::new("m0")),
        root_id: MessageId::new("m0"),
        depth: 2,
        delegation_id: None,
        created_at: 100,
    }
}

#[test]
fn every_channel_lists_the_human_and_all_live_agents_without_invitations() {
    let db = member_database();
    let repository = SqliteChannelRepository::new(db.clone());
    let mut channel = lobby();
    repository.insert(&channel).unwrap();
    let agent = |id: &str| MemberId::Agent(AgentId::new(id));
    let everyone = vec![MemberId::Human, agent("a"), agent("b"), agent("c")];
    assert_eq!(repository.get(&channel.id).unwrap().unwrap().member_ids, everyone, "招待していない c も入る");

    repository.remove_member(&channel.id, &agent("b")).unwrap();
    channel.name = "広場".to_owned();
    repository.update(&channel).unwrap();
    let stored = repository.list().unwrap();
    assert_eq!(stored[0].name, "広場");
    assert_eq!(stored[0].member_ids, everyone, "古いメンバー表から外しても読めて呼べる");

    db.with(|conn| conn.execute("UPDATE agents SET deleted_at=1 WHERE id='c'", [])).unwrap();
    assert!(!repository.get(&channel.id).unwrap().unwrap().has_member(&agent("c")), "削除したエージェントは除く");
    let legacy: i64 =
        db.with(|conn| conn.query_row("SELECT count(*) FROM channel_members", [], |row| row.get(0))).unwrap();
    assert_eq!(legacy, 2, "古いメンバー表は消さずに残す（me と a）");
}

#[test]
fn messages_get_increasing_seq_and_page_backwards() {
    let db = member_database();
    SqliteChannelRepository::new(db.clone()).insert(&lobby()).unwrap();
    add_root(&db);
    let repository = SqliteMessageRepository::new(db);
    let first = repository.insert(new_message("m1", "一つ目")).unwrap();
    let second = repository.insert(new_message("m2", "二つ目")).unwrap();
    let third = repository.insert(new_message("m3", "三つ目")).unwrap();
    assert!(first.seq < second.seq && second.seq < third.seq);

    let channel = ChannelId::new("c1");
    assert_eq!(repository.list(&channel, MessageFilter::All, None, 2).unwrap(), vec![second.clone(), third]);
    assert_eq!(repository.list(&channel, MessageFilter::All, Some(second.seq), 1).unwrap(), vec![first.clone()]);
    assert_eq!(first.mentions, vec![AgentId::new("b")]);
    assert_eq!(first.reply_to_id, Some(MessageId::new("m0")));
    assert_eq!(first.attachments[0].name, "screen.png", "添付のメタデータも保存する");
    assert_eq!(repository.get(&MessageId::new("m2")).unwrap(), Some(second));
    assert_eq!(repository.get(&MessageId::new("nope")).unwrap(), None);
}

#[test]
fn messages_of_conversations_are_the_latest_within_the_limit() {
    let db = member_database();
    SqliteChannelRepository::new(db.clone()).insert(&lobby()).unwrap();
    add_root(&db);
    let repository = SqliteMessageRepository::new(db);
    let in_root = |id: &str, root: &str| NewMessage { root_id: MessageId::new(root), ..new_message(id, id) };
    let a1 = repository.insert(in_root("a1", "a1")).unwrap();
    let b1 = repository.insert(in_root("b1", "b1")).unwrap();
    let a2 = repository.insert(in_root("a2", "a1")).unwrap();
    let a3 = repository.insert(in_root("a3", "a1")).unwrap();
    let channel = ChannelId::new("c1");
    let list =
        |roots: &[MessageId], limit| repository.list_in_conversations(&channel, roots, MessageFilter::All, limit);
    assert_eq!(list(&[MessageId::new("a1")], 2).unwrap(), vec![a2.clone(), a3.clone()]);
    assert_eq!(list(&[MessageId::new("a1"), MessageId::new("b1")], 10).unwrap(), vec![a1, b1, a2, a3]);
    assert!(list(&[], 10).unwrap().is_empty());
}

#[test]
fn progress_posts_can_be_left_out_or_listed_alone() {
    let db = member_database();
    SqliteChannelRepository::new(db.clone()).insert(&lobby()).unwrap();
    add_root(&db);
    let repository = SqliteMessageRepository::new(db);
    let progress = |id: &str| NewMessage { kind: MessageKind::Progress, ..new_message(id, id) };
    let reply1 = repository.insert(new_message("r1", "返答1")).unwrap();
    let post1 = repository.insert(progress("p1")).unwrap();
    let post2 = repository.insert(progress("p2")).unwrap();
    let reply2 = repository.insert(new_message("r2", "返答2")).unwrap();
    let channel = ChannelId::new("c1");
    let roots = [MessageId::new("m0")];
    let root = repository.get(&roots[0]).unwrap().unwrap();
    let (without, only) = (MessageFilter::WithoutProgress, MessageFilter::ProgressOnly);
    assert_eq!(repository.list(&channel, without, None, 2).unwrap(), vec![reply1.clone(), reply2.clone()]);
    assert_eq!(repository.list(&channel, only, None, 1).unwrap(), vec![post2.clone()]);
    assert_eq!(repository.list_in_conversations(&channel, &roots, without, 10).unwrap(), vec![root, reply1, reply2]);
    assert_eq!(repository.list_in_conversations(&channel, &roots, only, 10).unwrap(), vec![post1, post2]);
}

#[test]
fn deleting_a_channel_removes_its_members_and_messages() {
    let db = member_database();
    let channels = SqliteChannelRepository::new(db.clone());
    channels.insert(&lobby()).unwrap();
    add_root(&db);
    let messages = SqliteMessageRepository::new(db);
    messages.insert(new_message("m1", "消える発言")).unwrap();
    channels.delete(&ChannelId::new("c1")).unwrap();
    assert!(channels.list().unwrap().is_empty());
    assert!(messages.list(&ChannelId::new("c1"), MessageFilter::All, None, 50).unwrap().is_empty());
}

#[test]
fn latest_human_replies_count_only_chat_and_error_that_answer_the_human() {
    let db = member_database();
    let channels = SqliteChannelRepository::new(db.clone());
    channels.insert(&lobby()).unwrap();
    channels.insert(&Channel { id: ChannelId::new("c2"), name: "別".to_owned(), ..lobby() }).unwrap();
    let repository = SqliteMessageRepository::new(db);
    let post = |id: &str, channel: &str, author: Author, kind: MessageKind, reply_to: Option<&str>| {
        let message = NewMessage {
            channel_id: ChannelId::new(channel),
            author_id: author,
            kind,
            attachments: Vec::new(),
            mentions: Vec::new(),
            reply_to_id: reply_to.map(MessageId::new),
            root_id: MessageId::new(id),
            ..new_message(id, "本文")
        };
        repository.insert(message).unwrap();
    };
    let agent = |id: &str| Author::Agent(AgentId::new(id));
    post("h1", "c1", Author::Human, MessageKind::Chat, None);
    post("r1", "c1", agent("a"), MessageKind::Chat, Some("h1"));
    post("r2", "c1", agent("b"), MessageKind::Chat, Some("h1"));
    post("r3", "c1", agent("c"), MessageKind::Chat, Some("r1")); // 相談の返事（返信先がエージェント）
    post("r4", "c1", agent("c"), MessageKind::Autonomous, None); // 自発活動
    post("r5", "c1", agent("b"), MessageKind::Error, Some("h1")); // 失敗が b の最新
    post("h2", "c2", Author::Human, MessageKind::Chat, None);
    post("r6", "c2", agent("c"), MessageKind::Chat, Some("h2"));

    let here = repository.latest_human_replies(Some(&ChannelId::new("c1"))).unwrap();
    assert_eq!(here, vec![(AgentId::new("b"), MessageKind::Error), (AgentId::new("a"), MessageKind::Chat)]);
    let anywhere = repository.latest_human_replies(None).unwrap();
    assert_eq!(
        anywhere,
        vec![
            (AgentId::new("c"), MessageKind::Chat),
            (AgentId::new("b"), MessageKind::Error),
            (AgentId::new("a"), MessageKind::Chat)
        ]
    );
}
