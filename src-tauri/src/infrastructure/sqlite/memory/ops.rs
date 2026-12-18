//! 記憶操作の適用。投稿のトランザクション内で、失敗した記憶操作だけを一括で取り消す。
use guild_domain::author::Author;
use guild_domain::memory::{Class, Kind, Op, Problem, Scope, BOARD_CHARS, CORE_CHARS};
use guild_domain::message::{MessageKind, NewMessage};
use rusqlite::{params, Connection, OptionalExtension, Transaction};

/// 誰が・どのチャンネルで・いつ・どの発言から書くか
struct Writer<'a> {
    agent: &'a str,
    channel: &'a str,
    now: i64,
    source: &'a str,
}

pub(in crate::infrastructure::sqlite) fn apply(
    tx: &mut Transaction<'_>,
    message: &NewMessage,
    ops: &[Op],
) -> rusqlite::Result<Result<bool, Problem>> {
    if ops.is_empty() {
        return Ok(Ok(false));
    }
    if !matches!(message.author_id, Author::Agent(_))
        || !matches!(message.kind, MessageKind::Chat | MessageKind::Autonomous)
    {
        return Ok(Err(Problem::Denied));
    }
    let writer = Writer {
        agent: message.author_id.as_str(),
        channel: message.channel_id.as_str(),
        now: message.created_at,
        source: message.id.as_str(),
    };
    let mut point = tx.savepoint()?;
    let result = update(&point, &writer, ops);
    if result.is_err() {
        // rollback() は ROLLBACK TO。RELEASE まで明示し、失敗すれば外側を確定しない。
        point.rollback()?;
    }
    point.commit()?;
    Ok(result)
}

fn update(db: &Connection, writer: &Writer<'_>, ops: &[Op]) -> Result<bool, Problem> {
    let last: i64 = db.query_row("SELECT coalesce(max(id),0) FROM memory_cards", [], |r| r.get(0)).map_err(storage)?;
    let mut global = false;
    for (index, op) in (0_i64..).zip(ops) {
        let (card, body) = match op {
            Op::Add { scope, kind, importance, body, class } => (
                Card {
                    channel: (*scope == Scope::Channel).then(|| writer.channel.to_owned()),
                    kind: kind.as_str().to_owned(),
                    importance: *importance,
                    class: class.as_str().to_owned(),
                },
                body,
            ),
            Op::Supersede { id, body } => (retire(db, writer, *id, last)?, body),
            Op::Forget { id } => {
                global |= retire(db, writer, *id, last)?.channel.is_none();
                continue;
            }
            Op::Merge { ids, importance, body } => (merge(db, writer, ids, *importance, last, &mut global)?, body),
        };
        global |= card.channel.is_none();
        db.execute(
            "INSERT INTO memory_cards(agent_id,channel_id,kind,class,importance,body,created_at,source_message_id,op_index)
             VALUES(?,?,?,?,?,?,?,?,?)",
            params![
                writer.agent,
                card.channel,
                card.kind,
                card.class,
                card.importance,
                body,
                writer.now,
                writer.source,
                index
            ],
        )
        .map_err(storage)?;
    }
    ensure_budget(db, writer.agent)?;
    roll_board(db, writer.channel).map_err(storage)?;
    Ok(global)
}

/// まとめる元を消し、まとめた先の属性を返す。黒板はまとめられない。元にチャンネル限定があれば、先もそのチャンネル限定
fn merge(
    db: &Connection,
    writer: &Writer<'_>,
    ids: &[i64],
    importance: u8,
    last: i64,
    global: &mut bool,
) -> Result<Card, Problem> {
    let mut scoped = false;
    for id in ids {
        let source = retire(db, writer, *id, last)?;
        if source.kind == Kind::Board.as_str() {
            return Err(Problem::Missing);
        }
        *global |= source.channel.is_none();
        scoped |= source.channel.is_some();
    }
    Ok(Card {
        channel: scoped.then(|| writer.channel.to_owned()),
        kind: Kind::Episode.as_str().to_owned(),
        importance,
        class: Class::Lesson.as_str().to_owned(),
    })
}

struct Card {
    channel: Option<String>,
    kind: String,
    importance: u8,
    class: String,
}

/// 置き換え・削除の対象を消して、その属性を返す。自分の記憶（全体かこのチャンネル）と、このチャンネルの黒板が対象
fn retire(db: &Connection, writer: &Writer<'_>, id: i64, last: i64) -> Result<Card, Problem> {
    db.query_row(
        "DELETE FROM memory_cards WHERE id=?1 AND id<=?2
           AND ((kind<>'board' AND agent_id=?3 AND (channel_id IS NULL OR channel_id=?4))
             OR (kind='board' AND channel_id=?4))
         RETURNING channel_id,kind,importance,class",
        params![id, last, writer.agent, writer.channel],
        |r| Ok(Card { channel: r.get(0)?, kind: r.get(1)?, importance: r.get(2)?, class: r.get(3)? }),
    )
    .optional()
    .map_err(storage)?
    .ok_or(Problem::Missing)
}

pub(super) fn ensure_budget(db: &Connection, agent: &str) -> Result<(), Problem> {
    let widest: i64 = db
        .query_row(
            "WITH sizes AS (
           SELECT channel_id, sum(length(line)) AS n FROM memory_cards
           WHERE agent_id=?1 AND kind='core' GROUP BY channel_id
         )
         SELECT coalesce(max(n) FILTER (WHERE channel_id IS NULL),0)
              + coalesce(max(n) FILTER (WHERE channel_id IS NOT NULL),0) FROM sizes",
            [agent],
            |row| row.get(0),
        )
        .map_err(storage)?;
    if widest > CORE_CHARS as i64 {
        return Err(Problem::Full);
    }
    Ok(())
}

/// 黒板は約 800 字のローリング要約: 新しいものから数えて上限を超えた古いものを消す
pub(super) fn roll_board(db: &Connection, channel: &str) -> rusqlite::Result<usize> {
    db.execute(
        "DELETE FROM memory_cards WHERE id IN (
           SELECT id FROM (
             SELECT id, sum(length(line)) OVER (ORDER BY id DESC) AS total FROM memory_cards
             WHERE kind='board' AND channel_id=?1
           ) WHERE total > ?2)",
        params![channel, BOARD_CHARS as i64],
    )
}

/// 人間向けの書き出し（全体用の現役の記憶だけ。チャンネル限定・氷室は出さない）
pub(in crate::infrastructure::sqlite) fn generated(db: &Connection, agent: &str) -> rusqlite::Result<String> {
    db.query_row(
        "SELECT coalesce(group_concat(line,'' ORDER BY id),'') FROM memory_cards
         WHERE agent_id=?1 AND channel_id IS NULL AND kind<>'board' AND archived_at IS NULL",
        [agent],
        |row| row.get(0),
    )
}

pub(super) fn storage(_: rusqlite::Error) -> Problem {
    Problem::Storage
}
