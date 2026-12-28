use std::{fs, sync::Arc};

use guild_application::ports::{AgentRepository, MessageRepository};
use guild_domain::agent::{role_permissions, PermissionKey, Permissions};
use guild_domain::author::Author;
use guild_domain::ids::{AgentId, MessageId};
use rusqlite::{params, Connection};

use super::temp_dir;
use crate::infrastructure::sqlite::{schema, Database, SqliteAgentRepository, SqliteMessageRepository};

const RETIRED: [(&str, &str, &str); 5] = [
    ("ja", "箱庭作業者", "作業者"),
    ("en", "ＳＡＮＤＢＯＸＥＤＷＯＲＫＥＲ", "Worker"),
    ("zh-cn", "沙箱执行者", "执行者"),
    ("zh-tw", "沙箱執行者", "執行者"),
    ("ko", "샌드박스작업자", "작업자"),
];
const UNCHANGED: [(&str, &str); 4] =
    [("worker", "Worker"), ("ideator", "発想役"), ("expert", "專家"), ("manager", "매니저")];

/// 発案者の当時の権限（移行の凍結表と同じ値）
const FORMER_IDEATOR: Permissions = Permissions {
    web_search: true,
    web_fetch: true,
    write_files: true,
    write_anywhere: false,
    read_files: true,
    read_anywhere: false,
    run_commands: true,
    skills: true,
};

fn seed_v9(path: &std::path::Path) {
    let conn = Connection::open(path).unwrap();
    schema::create_v9(&conn).unwrap();
    for (id, tag) in RETIRED.map(|(id, before, _)| (id, before)).into_iter().chain(UNCHANGED) {
        conn.execute(
            "INSERT INTO agents (id,name,name_key,avatar,color,role_description,personality,tone,expertise,backend,
                model,backend_options_json,unmentioned,consultable,can_delegate,autonomy_enabled,autonomy_interval_min,
                created_at,voice_mode,voice_intensity)
             VALUES (?1,?1,?1,'','', '担当','性格','口調','','codex','','{}','answer',0,0,0,60,1,'off','weak')",
            [id],
        )
        .unwrap();
        conn.execute("INSERT INTO actors (id,kind,agent_id) VALUES (?1,'agent',?1)", [id]).unwrap();
        conn.execute("INSERT INTO agent_tags VALUES (?1,0,?2),(?1,1,'手動タグ')", params![id, tag]).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO channels VALUES ('c1','ロビー','','',1,1,NULL,0);
         INSERT INTO channel_members VALUES ('c1','ja',0);
         INSERT INTO messages (id,channel_id,author_id,content,kind,root_id,depth,created_at)
           VALUES ('m1','c1','ja','過去の発言','chat','m1',0,1);",
    )
    .unwrap();
}

fn assert_migrated_agents(repo: &SqliteAgentRepository, limited: Permissions) {
    for (id, _, tag) in RETIRED {
        let agent = repo.get(&AgentId::new(id)).unwrap().unwrap();
        assert_eq!(agent.tags, [tag, "手動タグ"]);
        assert_eq!(agent.behavior().permissions, limited, "{id}");
        assert!(agent.legacy_permissions);
        assert!(agent.explicit_permissions.is_empty());
        assert_eq!(agent.role, "担当");
    }
    for (id, tag) in UNCHANGED {
        let agent = repo.get(&AgentId::new(id)).unwrap().unwrap();
        assert_eq!(agent.tags, [tag, "手動タグ"]);
        // 移行は当時の役割の値で確定する。1.0.26 で作業者の初期値に足した外の読み取りは、旧データには付けない。
        // 発案者（発想役）はいまは無い役割なので、いまの初期値ではなく当時の値で確かめる
        let mut previous = if id == "ideator" { FORMER_IDEATOR } else { role_permissions(&agent.tags) };
        previous.read_anywhere &= id != "worker";
        assert_eq!(agent.permissions, previous, "{id}");
    }
}

#[test]
fn previous_permissions_survive_retagging_and_reopen() {
    let dir = temp_dir("permission-upgrade");
    let path = dir.join("guild.db");
    seed_v9(&path);

    let work = dir.join("agents/ja/work");
    fs::create_dir_all(&work).unwrap();
    fs::write(work.join("MEMORY.md"), "記録").unwrap();

    let db = Arc::new(Database::open(&path).unwrap());
    let repo = SqliteAgentRepository::new(db.clone());
    let limited =
        Permissions { read_files: true, write_files: true, run_commands: true, skills: true, ..Permissions::default() };
    assert_migrated_agents(&repo, limited);
    let message = SqliteMessageRepository::new(db.clone()).get(&MessageId::new("m1")).unwrap().unwrap();
    let id = AgentId::new("ja");
    assert_eq!(message.author_id, Author::Agent(id.clone()));
    assert_eq!(message.content, "過去の発言");
    assert_eq!(fs::read_to_string(work.join("MEMORY.md")).unwrap(), "記録");

    let mut edited = repo.get(&id).unwrap().unwrap();
    let mut settings = super::input("expert", &edited.name);
    settings.backend = edited.backend.clone();
    settings.permissions = Some(Permissions { run_commands: false, web_search: true, ..edited.permissions });
    settings.explicit_permissions = Some(vec![PermissionKey::WebSearch, PermissionKey::RunCommands]);
    edited.apply(settings);
    assert_eq!(edited.explicit_permissions, [PermissionKey::WebSearch, PermissionKey::RunCommands]);
    assert!(!edited.legacy_permissions);
    repo.update(&edited).unwrap();
    drop(repo);
    drop(db);

    let reopened = Arc::new(Database::open(&path).unwrap());
    assert_eq!(SqliteAgentRepository::new(reopened).get(&id).unwrap(), Some(edited));
    fs::remove_dir_all(dir).unwrap();
}
