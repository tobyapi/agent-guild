//! エージェントのリポジトリ。名前は正規化した name_key で一意（削除されていないものの間で）。

use std::sync::Arc;

use guild_application::ports::AgentRepository;
use guild_application::{AppError, AppResult};
use guild_domain::agent::{name_key, name_taken, Agent, UnmentionedPolicy};
use guild_domain::autonomy::AutonomyMode;
use guild_domain::ids::{AgentId, ChannelId};
use guild_domain::voice::VoiceSettings;
use rusqlite::{params, Connection, OptionalExtension, Row};

use super::codec::{is_unique_violation, json_column, parsed_column, storage, to_json};
use super::database::{Database, DbError};

const COLUMNS: &str = "id, name, avatar, color, \
    (SELECT json_group_array(label) FROM (SELECT label FROM agent_tags WHERE agent_id=agents.id ORDER BY position)), \
    role_description, personality, tone, expertise, backend, model, backend_options_json, unmentioned, consultable, \
    can_delegate, autonomy_enabled, autonomy_interval_min, autonomy_channel_id, last_autonomous_at, created_at, \
    deleted_at, coalesce(frame_id,''), voice_mode, voice_styles_json, permissions_json, legacy_permissions, explicit_permissions_json, \
    autonomy_mode, autonomy_seen_seq, persona_json";

pub struct SqliteAgentRepository {
    db: Arc<Database>,
}

impl SqliteAgentRepository {
    pub fn new(db: Arc<Database>) -> Self {
        Self { db }
    }
}

impl AgentRepository for SqliteAgentRepository {
    fn list(&self) -> AppResult<Vec<Agent>> {
        self.db.with(list_all).map_err(storage)
    }

    fn get(&self, id: &AgentId) -> AppResult<Option<Agent>> {
        let sql = format!("SELECT {COLUMNS} FROM agents WHERE id = ?1");
        self.db.with(|conn| conn.query_row(&sql, [id.as_str()], read_agent).optional()).map_err(storage)
    }

    fn insert(&self, agent: &Agent) -> AppResult<()> {
        self.db
            .with(|conn| {
                let tx = conn.unchecked_transaction()?;
                insert_agent(&tx, agent)?;
                super::channel_roles::sync_agent(&tx, agent)?;
                tx.commit()
            })
            .map_err(name_conflict)
    }

    fn update(&self, agent: &Agent) -> AppResult<()> {
        self.db
            .with(|conn| {
                let tx = conn.unchecked_transaction()?;
                if write_agent(&tx, agent, UPDATE)? > 0 {
                    tx.execute("DELETE FROM agent_tags WHERE agent_id=?1", [agent.id.as_str()])?;
                    write_tags(&tx, agent)?;
                }
                tx.commit()
            })
            .map_err(name_conflict)
    }

    fn record_autonomous_run(&self, agent: &Agent, at: i64, seen: Option<i64>) -> AppResult<()> {
        let channel = agent.autonomy_channel_id.as_ref().map(ChannelId::as_str);
        let fields = params![agent.id.as_str(), at, seen, agent.autonomy_mode.as_str(), channel];
        self.db.with(|conn| conn.execute(RECORD_RUN, fields)).map(|_| ()).map_err(storage)
    }

    fn clear_frame(&self, frame_id: &str) -> AppResult<()> {
        let sql = "UPDATE agents SET frame_id=NULL WHERE frame_id=?1";
        self.db.with(|conn| conn.execute(sql, [frame_id])).map(|_| ()).map_err(storage)
    }

    fn mark_deleted(&self, id: &AgentId, deleted_at: i64) -> AppResult<()> {
        self.db
            .with(|conn| {
                let tx = conn.unchecked_transaction()?;
                tx.execute("UPDATE agents SET deleted_at = ?2 WHERE id = ?1", params![id.as_str(), deleted_at])?;
                super::channel_roles::forget_agent(&tx, id)?;
                tx.commit()
            })
            .map_err(storage)
    }
}

/// 名前の一意索引に当たったら、入力の誤り（validation）として返す
fn name_conflict(error: DbError) -> AppError {
    if is_unique_violation(&error) {
        AppError::Validation(name_taken())
    } else {
        storage(error)
    }
}

/// 削除済みも含む全エージェント（作成順）
pub(super) fn list_all(conn: &Connection) -> rusqlite::Result<Vec<Agent>> {
    let sql = format!("SELECT {COLUMNS} FROM agents ORDER BY created_at, rowid");
    conn.prepare(&sql)?.query_map([], read_agent)?.collect()
}

pub(super) fn insert_agent(conn: &Connection, agent: &Agent) -> rusqlite::Result<()> {
    write_agent(conn, agent, INSERT)?;
    conn.execute("INSERT INTO actors (id,kind,agent_id) VALUES (?1,'agent',?1)", [agent.id.as_str()])?;
    write_tags(conn, agent)
}

const INSERT: &str = "INSERT INTO agents (id,name,name_key,avatar,color,role_description,personality,tone,expertise,
    backend,model,backend_options_json,unmentioned,consultable,can_delegate,autonomy_enabled,autonomy_interval_min,
    autonomy_channel_id,last_autonomous_at,frame_id,voice_mode,voice_intensity,voice_styles_json,permissions_json,legacy_permissions,explicit_permissions_json,
    autonomy_mode,autonomy_seen_seq,persona_json,created_at,deleted_at)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,nullif(?20,''),?21,'weak',?22,?23,?24,?25,?26,?27,?28,?29,?30)";
/// 編集の保存。自発活動の時刻は書かず、見た位置は、活動の種類と投稿先が保存済みと同じなら保ち、違えば最初からにする
/// （先に読んだ値を書くと、その間の自発活動の記録を戻してしまう）
const UPDATE: &str = "UPDATE agents SET name=?2,name_key=?3,avatar=?4,color=?5,role_description=?6,personality=?7,
    tone=?8,expertise=?9,backend=?10,model=?11,backend_options_json=?12,unmentioned=?13,consultable=?14,
    can_delegate=?15,autonomy_enabled=?16,autonomy_interval_min=?17,autonomy_channel_id=?18,
    frame_id=nullif(?20,''),voice_mode=?21,voice_intensity='weak',voice_styles_json=?22,permissions_json=?23,legacy_permissions=?24,explicit_permissions_json=?25,
    autonomy_mode=?26,autonomy_seen_seq=CASE WHEN autonomy_mode=?26 AND autonomy_channel_id IS ?18
    THEN autonomy_seen_seq ELSE 0 END,persona_json=?28 WHERE id=?1";
/// 見た位置は、値があり、活動の種類と投稿先が読んだときのままなら書く
const RECORD_RUN: &str = "UPDATE agents SET last_autonomous_at=?2, autonomy_seen_seq=CASE
    WHEN ?3 IS NOT NULL AND autonomy_mode=?4 AND autonomy_channel_id IS ?5 THEN ?3 ELSE autonomy_seen_seq END WHERE id=?1";

fn write_agent(conn: &Connection, agent: &Agent, sql: &str) -> rusqlite::Result<usize> {
    // v9 の制約に合わせる互換値。設定として保存するのは文体のリストだけ。
    let mode = if agent.voice.styles.is_empty() { "off" } else { "fixed" };
    let fields = params![
        agent.id.as_str(),
        agent.name,
        name_key(&agent.name),
        agent.avatar,
        agent.color,
        agent.role,
        agent.personality,
        agent.tone,
        agent.expertise,
        agent.backend,
        agent.model,
        to_json(&agent.backend_options)?,
        agent.unmentioned.as_str(),
        agent.consultable,
        agent.can_delegate,
        agent.autonomy_enabled,
        agent.autonomy_interval_min,
        agent.autonomy_channel_id.as_ref().map(ChannelId::as_str),
        agent.last_autonomous_at,
        agent.frame,
        mode,
        to_json(&agent.voice.styles)?,
        to_json(&agent.permissions)?,
        agent.legacy_permissions,
        to_json(&agent.explicit_permissions)?,
        agent.autonomy_mode.as_str(),
        agent.autonomy_seen_seq,
        to_json(&agent.persona)?,
        agent.created_at,
        agent.deleted_at
    ];
    let mut stmt = conn.prepare_cached(sql)?;
    let count = stmt.parameter_count();
    stmt.execute(&fields[..count])
}

fn write_tags(conn: &Connection, agent: &Agent) -> rusqlite::Result<()> {
    let mut add = conn.prepare_cached("INSERT INTO agent_tags (agent_id,position,label) VALUES (?1,?2,?3)")?;
    for (position, label) in (0_i64..).zip(agent.tags.iter()) {
        add.execute(params![agent.id.as_str(), position, label])?;
    }
    Ok(())
}

fn read_agent(row: &Row<'_>) -> rusqlite::Result<Agent> {
    let tags: Vec<String> = json_column(row, 4)?;
    let mode: String = row.get(22)?;
    Ok(Agent {
        id: AgentId::new(row.get::<_, String>(0)?),
        name: row.get(1)?,
        avatar: row.get(2)?,
        color: row.get(3)?,
        permissions: json_column(row, 24)?,
        legacy_permissions: row.get(25)?,
        explicit_permissions: json_column(row, 26)?,
        tags,
        role: row.get(5)?,
        personality: row.get(6)?,
        tone: row.get(7)?,
        expertise: row.get(8)?,
        backend: row.get(9)?,
        model: row.get(10)?,
        backend_options: json_column(row, 11)?,
        unmentioned: parsed_column(row, 12, UnmentionedPolicy::parse)?,
        consultable: row.get(13)?,
        can_delegate: row.get(14)?,
        autonomy_enabled: row.get(15)?,
        autonomy_interval_min: row.get(16)?,
        autonomy_channel_id: row.get::<_, Option<String>>(17)?.map(ChannelId::new),
        last_autonomous_at: row.get(18)?,
        autonomy_mode: parsed_column(row, 27, AutonomyMode::parse)?,
        autonomy_seen_seq: row.get(28)?,
        persona: json_column(row, 29)?,
        created_at: row.get(19)?,
        deleted_at: row.get(20)?,
        frame: row.get(21)?,
        voice: VoiceSettings::from_stored(Some(&mode), json_column(row, 23)?),
    })
}
