use rusqlite::Connection;

pub(super) const APPLICATION_ID: i32 = 0x4755_494c;
pub(super) const VERSION: i64 = 14;
/// 版 8 の形（凍結）。新規作成でも、この上に UPGRADE_V9 を重ねる
pub(super) const DDL: &str = include_str!("schema-v1.sql");
/// 版 8 → 9: 会話の文体に「指定」と文体の並びを足す（agents を作り直す）
pub(super) const UPGRADE_V9: &str = include_str!("schema-v9.sql");
pub(super) const UPGRADE_V10: &str = include_str!("schema-v10.sql");
pub(super) const UPGRADE_V12: &str = include_str!("schema-v12.sql");
/// 版 12 → 13: 記憶の手帳（黒板・氷室）・自発活動の種類・4層ペルソナ・人間のリアクション・表情の差分
pub(super) const UPGRADE_V13: &str = include_str!("schema-v13.sql");
pub(super) const STRUCTURE: u64 = 0x8311_0cc0_8e6f_7490;
pub(super) const STRUCTURE_V13: u64 = 0x917b216eabf55155;
pub(super) const STRUCTURE_V12: u64 = 0xb373f098c161deeb;
pub(super) const STRUCTURE_V11: u64 = 0x82fbdaf6df3e36e2;
pub(super) const STRUCTURE_V10: u64 = 0xab87e0aa315afa63;
pub(super) const STRUCTURE_V9: u64 = 0x350347a18c17f266;
/// 版 8 の形の指紋。この形の版 8 だけを版 9 へ上げる
pub(super) const STRUCTURE_V8: u64 = 0xf959f1a4b64c56dd;
pub(super) fn create(conn: &Connection) -> rusqlite::Result<()> {
    create_v9(conn)?;
    conn.execute_batch(UPGRADE_V10)?;
    upgrade_v11(conn)?;
    upgrade_v12(conn)?;
    upgrade_v13(conn)?;
    upgrade_v14(conn)
}

pub(super) fn upgrade_v11(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(include_str!("schema-v11.sql"))?;
    conn.pragma_update(None, "user_version", 11)
}

pub(super) fn upgrade_v12(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(UPGRADE_V12)?;
    conn.pragma_update(None, "user_version", 12)
}

pub(super) fn upgrade_v13(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(UPGRADE_V13)?;
    conn.pragma_update(None, "user_version", 13)
}

/// 版 13 → 14: チャンネルごとの役割。今の保存値を全チャンネルにそのまま写す
pub(super) fn upgrade_v14(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(include_str!("schema-v14.sql"))?;
    super::channel_roles::backfill(conn)?;
    conn.pragma_update(None, "user_version", VERSION)
}

pub(super) fn create_v9(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(DDL)?;
    conn.execute_batch(UPGRADE_V9)?;
    conn.pragma_update(None, "application_id", APPLICATION_ID)?;
    conn.pragma_update(None, "user_version", 9)
}

fn hash_text(hash: &mut u64, text: &str) {
    for b in text.replace("\r\n", "\n").bytes().chain(std::iter::once(0)) {
        *hash = (*hash ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3);
    }
}

pub(super) fn structure(conn: &Connection) -> rusqlite::Result<u64> {
    let mut rows = conn.prepare(
        "SELECT type,name,sql FROM main.sqlite_schema WHERE substr(name,1,7) <> 'sqlite_' ORDER BY type,name",
    )?;
    let mut rows = rows.query([])?;
    let mut hash = 0xcbf2_9ce4_8422_2325;
    while let Some(row) = rows.next()? {
        for i in 0..3 {
            hash_text(&mut hash, &row.get::<_, String>(i)?);
        }
    }
    Ok(hash)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn v1_schema_matches_its_frozen_definition() {
        let mut digest = 0xcbf2_9ce4_8422_2325;
        hash_text(&mut digest, DDL);
        assert_eq!(digest, 0x301aeaffe671f77a);
        let mut digest = 0xcbf2_9ce4_8422_2325;
        hash_text(&mut digest, UPGRADE_V9);
        assert_eq!(digest, 0x23f13912e3a8edcb);
        let v8 = Connection::open_in_memory().unwrap();
        v8.execute_batch(DDL).unwrap();
        assert_eq!(structure(&v8).unwrap(), STRUCTURE_V8);
        let v9 = Connection::open_in_memory().unwrap();
        create_v9(&v9).unwrap();
        assert_eq!(structure(&v9).unwrap(), STRUCTURE_V9);
        v9.execute_batch(UPGRADE_V10).unwrap();
        assert_eq!(structure(&v9).unwrap(), STRUCTURE_V10);
        upgrade_v11(&v9).unwrap();
        assert_eq!(structure(&v9).unwrap(), STRUCTURE_V11);
        upgrade_v12(&v9).unwrap();
        assert_eq!(structure(&v9).unwrap(), STRUCTURE_V12);
        upgrade_v13(&v9).unwrap();
        assert_eq!(structure(&v9).unwrap(), STRUCTURE_V13);
        upgrade_v14(&v9).unwrap();
        assert_eq!(structure(&v9).unwrap(), STRUCTURE);
        let c = Connection::open_in_memory().unwrap();
        create(&c).unwrap();
        assert_eq!(structure(&c).unwrap(), STRUCTURE);
    }
}
