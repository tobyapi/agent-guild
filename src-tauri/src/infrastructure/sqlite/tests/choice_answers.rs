use guild_application::ports::{ChannelRepository, MessageRepository};
use guild_domain::author::{Author, MemberId};
use guild_domain::ids::{AgentId, MessageId};
use guild_domain::message::NewMessage;

use super::channels_messages::{add_root, lobby, member_database, new_message};
use crate::infrastructure::sqlite::{SqliteChannelRepository, SqliteMessageRepository};

fn answer(id: &str, question: &MessageId) -> NewMessage {
    NewMessage {
        author_id: Author::Human,
        attachments: Vec::new(),
        reply_to_id: Some(question.clone()),
        root_id: MessageId::new(id),
        ..new_message(id, "@a B. 続ける")
    }
}

#[test]
fn choice_queries_restore_the_link_and_do_not_save_twice() {
    let db = member_database();
    let channels = SqliteChannelRepository::new(db.clone());
    let channel = lobby();
    channels.insert(&channel).unwrap();
    add_root(&db);
    let repository = SqliteMessageRepository::new(db.clone());
    let first = repository.insert(new_message("q1", "選びますか？ A2UI")).unwrap();
    let second = repository.insert(new_message("q2", "もう一件 a2ui")).unwrap();

    let (saved, inserted) = repository.publish_choice_answer(answer("h1", &first.id), &first.id).unwrap().unwrap();
    assert!(inserted);
    let restored = SqliteMessageRepository::new(db.clone());
    assert_eq!(
        restored.publish_choice_answer(answer("h2", &first.id), &first.id).unwrap(),
        Some((saved.clone(), false)),
    );
    assert_eq!(restored.list_choice_activity(None, 0, 2).unwrap(), vec![second.clone(), saved]);
    assert_eq!(restored.list_choice_activity(Some(second.seq), 0, 2).unwrap(), vec![first]);

    let author = MemberId::Agent(AgentId::new("a"));
    db.with(|conn| conn.execute("UPDATE channels SET history_after_seq=?1 WHERE id='c1'", [second.seq])).unwrap();
    assert!(restored.publish_choice_answer(answer("h3", &second.id), &second.id).unwrap().is_none());
    db.with(|conn| conn.execute("UPDATE channels SET history_after_seq=NULL WHERE id='c1'", [])).unwrap();
    channels.remove_member(&channel.id, &author).unwrap();
    let answered = restored.publish_choice_answer(answer("h3", &second.id), &second.id).unwrap();
    assert!(answered.is_some_and(|(_, inserted)| inserted), "古いメンバー表に無くても、全員がメンバーなので答えられる");
    let third = repository.insert(new_message("q3", "三件目 a2ui")).unwrap();
    db.with(|conn| conn.execute("UPDATE agents SET deleted_at=123 WHERE id='a'", [])).unwrap();
    assert!(restored.publish_choice_answer(answer("h4", &third.id), &third.id).unwrap().is_none());
}

#[test]
fn only_a_system_reply_marks_the_message_as_done() {
    let db = member_database();
    SqliteChannelRepository::new(db.clone()).insert(&lobby()).unwrap();
    add_root(&db);
    let repository = SqliteMessageRepository::new(db);
    let button = repository.insert(new_message("q1", "a2ui")).unwrap();
    repository.insert(answer("h1", &button.id)).unwrap();
    assert!(!repository.has_system_reply(&button).unwrap());
    repository.insert(NewMessage { author_id: Author::System, ..answer("s1", &button.id) }).unwrap();
    assert!(repository.has_system_reply(&button).unwrap());
}
