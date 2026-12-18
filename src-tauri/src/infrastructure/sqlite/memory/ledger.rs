//! 記憶の手帳（人間が見て直す）の読み書き。刻印の容量と黒板の上限は、エージェントの記憶操作と同じ規則で守る。

use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::memory::{valid_body, CardPatch, CardScope, Class, Kind, MemoryCard, NewCard, Problem};
use rusqlite::{params, Connection, OptionalExtension, Row};

use super::ops::{ensure_budget, roll_board, storage};
use crate::infrastructure::sqlite::codec::parsed_column;

const CARD: &str = "id,agent_id,channel_id,kind,class,importance,body,length(line),created_at,recall_count,
    last_recalled_at,archived_at";

fn read(row: &Row<'_>) -> rusqlite::Result<MemoryCard> {
    Ok(MemoryCard {
        id: row.get(0)?,
        agent_id: row.get::<_, Option<String>>(1)?.map(AgentId::new),
        channel_id: row.get::<_, Option<String>>(2)?.map(ChannelId::new),
        kind: parsed_column(row, 3, Kind::parse)?,
        class: parsed_column(row, 4, Class::parse)?,
        importance: row.get(5)?,
        body: row.get(6)?,
        chars: row.get(7)?,
        created_at: row.get(8)?,
        recall_count: row.get(9)?,
        last_recalled_at: row.get(10)?,
        archived_at: row.get(11)?,
    })
}

fn select(db: &Connection, clause: &str, key: &str) -> rusqlite::Result<Vec<MemoryCard>> {
    db.prepare(&format!("SELECT {CARD} FROM memory_cards WHERE {clause} ORDER BY id"))?
        .query_map([key], read)?
        .collect()
}

/// エージェント本人の記憶（黒板は含めない。氷室は含める）
pub(super) fn list(db: &Connection, agent: &str) -> rusqlite::Result<Vec<MemoryCard>> {
    select(db, "agent_id=?1 AND kind<>'board'", agent)
}

pub(super) fn board(db: &Connection, channel: &str) -> rusqlite::Result<Vec<MemoryCard>> {
    select(db, "kind='board' AND channel_id=?1", channel)
}

pub(super) fn get(db: &Connection, id: i64) -> rusqlite::Result<Option<MemoryCard>> {
    db.query_row(&format!("SELECT {CARD} FROM memory_cards WHERE id=?1"), [id], read).optional()
}

/// 棚卸しの候補: 現役のエピソードのうち、教訓以外を、長く使っていない順に
pub(super) fn stale(db: &Connection, agent: &str, channel: &str, limit: usize) -> rusqlite::Result<Vec<MemoryCard>> {
    db.prepare(&format!(
        "SELECT {CARD} FROM memory_cards
         WHERE agent_id=?1 AND kind='episode' AND archived_at IS NULL AND class<>'lesson'
           AND (channel_id IS NULL OR channel_id=?2)
         ORDER BY coalesce(last_recalled_at,created_at),id LIMIT ?3"
    ))?
    .query_map(params![agent, channel, limit as i64], read)?
    .collect()
}

/// 棚卸しの候補の件数と、そのうちいちばん新しい ID
pub(super) fn stale_mark(db: &Connection, agent: &str, channel: &str) -> rusqlite::Result<(usize, i64)> {
    db.query_row(
        "SELECT count(*),coalesce(max(id),0) FROM memory_cards
         WHERE agent_id=?1 AND kind='episode' AND archived_at IS NULL AND class<>'lesson'
           AND (channel_id IS NULL OR channel_id=?2)",
        [agent, channel],
        |row| Ok((row.get::<_, i64>(0)? as usize, row.get(1)?)),
    )
}

fn valid(card: &NewCard) -> bool {
    let owner = match card.kind {
        Kind::Board => card.channel_id.is_some(),
        Kind::Core | Kind::Episode => card.agent_id.is_some(),
    };
    owner && (1..=5).contains(&card.importance) && valid_body(&card.body)
}

/// 足した記憶を返す。刻印の容量を超えるなら Full（何も変えない）
pub(super) fn insert(db: &Connection, card: &NewCard, now: i64) -> rusqlite::Result<Result<MemoryCard, Problem>> {
    if !valid(card) {
        return Ok(Err(Problem::Format));
    }
    let tx = db.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO memory_cards(agent_id,channel_id,kind,class,importance,body,created_at,op_index)
         VALUES(?,?,?,?,?,?,?,0)",
        params![
            card.agent_id.as_ref().map(AgentId::as_str),
            card.channel_id.as_ref().map(ChannelId::as_str),
            card.kind.as_str(),
            card.class.as_str(),
            card.importance,
            card.body,
            now
        ],
    )?;
    let id = tx.last_insert_rowid();
    finish(tx, id)
}

/// 容量を確かめて確定する（超えたら取り消す）
fn finish(tx: rusqlite::Transaction<'_>, id: i64) -> rusqlite::Result<Result<MemoryCard, Problem>> {
    let Some(card) = get(&tx, id)? else {
        return Ok(Err(Problem::Missing));
    };
    if let Some(agent) = card.agent_id.as_ref().filter(|_| card.kind == Kind::Core) {
        if let Err(problem) = ensure_budget(&tx, agent.as_str()) {
            return Ok(Err(problem));
        }
    }
    if let (Kind::Board, Some(channel)) = (card.kind, &card.channel_id) {
        roll_board(&tx, channel.as_str())?;
    }
    tx.commit()?;
    Ok(Ok(card))
}

/// 変更後の形を決める。黒板は本文だけを直せる。氷室はエピソードだけ
fn patched(card: &MemoryCard, patch: &CardPatch, now: i64) -> Option<MemoryCard> {
    let mut next = card.clone();
    if let Some(body) = &patch.body {
        next.body = body.clone();
    }
    if card.kind == Kind::Board {
        let only_body = patch.kind.is_none() && patch.scope.is_none() && patch.archived.is_none();
        return (only_body && valid_body(&next.body)).then_some(next);
    }
    next.kind = patch.kind.unwrap_or(card.kind);
    next.class = patch.class.unwrap_or(card.class);
    next.importance = patch.importance.unwrap_or(card.importance);
    match &patch.scope {
        Some(CardScope::Global) => next.channel_id = None,
        Some(CardScope::Channel { channel_id }) => next.channel_id = Some(channel_id.clone()),
        None => (),
    }
    match patch.archived {
        Some(true) => next.archived_at = Some(card.archived_at.unwrap_or(now)),
        Some(false) => next.archived_at = None,
        None => (),
    }
    if next.kind != Kind::Episode {
        next.archived_at = None;
    }
    let ok = next.kind != Kind::Board && (1..=5).contains(&next.importance) && valid_body(&next.body);
    ok.then_some(next)
}

pub(super) fn update(
    db: &Connection,
    id: i64,
    patch: &CardPatch,
    now: i64,
) -> rusqlite::Result<Result<MemoryCard, Problem>> {
    let tx = db.unchecked_transaction()?;
    let Some(card) = get(&tx, id)? else {
        return Ok(Err(Problem::Missing));
    };
    let Some(next) = patched(&card, patch, now) else {
        return Ok(Err(Problem::Format));
    };
    let saved = tx.execute(
        "UPDATE memory_cards SET body=?2,kind=?3,class=?4,importance=?5,channel_id=?6,archived_at=?7 WHERE id=?1",
        params![
            id,
            next.body,
            next.kind.as_str(),
            next.class.as_str(),
            next.importance,
            next.channel_id.as_ref().map(ChannelId::as_str),
            next.archived_at
        ],
    );
    match saved {
        Ok(_) => finish(tx, id),
        // 消えたチャンネルを指した、など
        Err(error) => Ok(Err(storage(error))),
    }
}

pub(super) fn delete(db: &Connection, id: i64) -> rusqlite::Result<Option<MemoryCard>> {
    let card = get(db, id)?;
    db.execute("DELETE FROM memory_cards WHERE id=?1", [id])?;
    Ok(card)
}

/// その話題（語を含む記憶）をまとめて忘れる。消した件数を返す
pub(super) fn forget_topic(db: &Connection, agent: &str, topic: &str) -> rusqlite::Result<usize> {
    db.execute(
        "DELETE FROM memory_cards WHERE agent_id=?1 AND kind<>'board' AND instr(lower(body),lower(?2))>0",
        params![agent, topic],
    )
}
