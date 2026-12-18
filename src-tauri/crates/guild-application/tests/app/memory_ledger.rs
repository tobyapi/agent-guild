//! 記憶の手帳（MemoryService）: 人間が見て直す・話題ごと忘れる・沈降の周期。

use guild_application::ports::MemorySweep;
use guild_application::AppError;
use guild_domain::memory::{CardPatch, CardScope, Class, Kind, NewCard, CORE_CHARS};

use crate::support::TestApp;

fn card(agent: Option<&guild_domain::agent::Agent>, kind: Kind, body: &str) -> NewCard {
    NewCard {
        agent_id: agent.map(|agent| agent.id.clone()),
        channel_id: None,
        kind,
        class: Class::Note,
        importance: 3,
        body: body.to_owned(),
    }
}

#[tokio::test]
async fn the_ledger_lists_edits_and_announces_each_change() {
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let room = app.channel("記録", &[&haru]);
    let memory = &app.services.memory;

    let pinned = memory.add(card(Some(&haru), Kind::Core, "  数値には出典を添える  ")).unwrap();
    assert_eq!(pinned.body, "数値には出典を添える", "前後の空白は落とす");
    let ledger = memory.ledger(&haru.id).unwrap();
    assert_eq!((ledger.cards.len(), ledger.core_limit), (1, CORE_CHARS));
    assert_eq!(app.events.memory_changes.lock().last(), Some(&(Some(haru.id.clone()), None)));

    // 刻印を外してチャンネル限定にする
    let patch = CardPatch {
        kind: Some(Kind::Episode),
        scope: Some(CardScope::Channel { channel_id: room.id.clone() }),
        archived: Some(true),
        ..CardPatch::default()
    };
    let moved = memory.update(pinned.id, patch).unwrap();
    assert_eq!((moved.kind, moved.channel_id.as_ref()), (Kind::Episode, Some(&room.id)));
    assert!(moved.archived_at.is_some(), "氷室へ送れる");

    // 黒板に人間が書いたものは持ち主を付けず、チャンネルの変化として知らせる
    let mut note = card(Some(&haru), Kind::Board, "目的: 集計を金曜までに");
    note.channel_id = Some(room.id.clone());
    let posted = memory.add(note).unwrap();
    assert_eq!(posted.agent_id, None);
    assert_eq!(memory.board(&room.id).unwrap().len(), 1);
    assert_eq!(memory.ledger(&haru.id).unwrap().cards.len(), 1, "黒板は本人の手帳に混ぜない");
    assert_eq!(app.events.memory_changes.lock().last(), Some(&(None, Some(room.id.clone()))));

    memory.delete(posted.id).unwrap();
    assert!(matches!(memory.delete(posted.id), Err(AppError::NotFound(_))));
    assert!(matches!(memory.update(999, CardPatch::default()), Err(AppError::NotFound(_))));
    assert!(matches!(memory.add(card(Some(&haru), Kind::Episode, "   ")), Err(AppError::Validation(_))));
}

#[tokio::test]
async fn a_topic_is_forgotten_at_once_but_not_from_a_single_character() {
    let app = TestApp::new();
    let (haru, sora) = (app.agent("worker", "ハル"), app.agent("worker", "ソラ"));
    let memory = &app.services.memory;
    for body in ["旧サーバーの移行手順", "旧サーバーの管理者は田中さん", "新しい定例は金曜"]
    {
        memory.add(card(Some(&haru), Kind::Episode, body)).unwrap();
    }
    memory.add(card(Some(&sora), Kind::Episode, "旧サーバーの電源は落とさない")).unwrap();
    assert!(matches!(memory.forget_topic(&haru.id, "旧"), Err(AppError::Validation(_))), "1字では広く消えすぎる");
    let before = app.events.memory_changes.lock().len();
    assert_eq!(memory.forget_topic(&haru.id, " 旧サーバー ").unwrap(), 2);
    assert_eq!(memory.ledger(&haru.id).unwrap().cards.len(), 1);
    assert_eq!(memory.ledger(&sora.id).unwrap().cards.len(), 1, "ほかの人の記憶には触れない");
    assert_eq!(app.events.memory_changes.lock().len(), before + 1);
    assert_eq!(memory.forget_topic(&haru.id, "旧サーバー").unwrap(), 0);
    assert_eq!(app.events.memory_changes.lock().len(), before + 1, "消えなければ知らせない");
    let gone = guild_domain::ids::AgentId::new("nobody");
    assert!(matches!(memory.ledger(&gone), Err(AppError::NotFound(_))));
}

#[tokio::test]
async fn the_sweep_runs_at_most_hourly_and_announces_only_real_changes() {
    const HOUR: i64 = 60 * 60 * 1000;
    let app = TestApp::new();
    let haru = app.agent("worker", "ハル");
    let memory = &app.services.memory;
    let sink = || MemorySweep { sunk: 2, expired: 1, owners: vec![haru.id.clone()] };

    *app.store.next_sweep.lock() = MemorySweep::default();
    memory.sweep_if_due(HOUR).unwrap();
    assert!(app.events.memory_changes.lock().is_empty(), "何も沈まなければ知らせない");

    *app.store.next_sweep.lock() = sink();
    memory.sweep_if_due(HOUR + 60_000).unwrap();
    assert!(app.events.memory_changes.lock().is_empty(), "1時間に1回まで");
    memory.sweep_if_due(2 * HOUR).unwrap();
    assert_eq!(*app.events.memory_changes.lock(), [(None, None)], "全体の整理として知らせる");
    assert_eq!(app.workspace.generated.lock().len(), 1, "持ち主の書き出しを作り直す");
}
