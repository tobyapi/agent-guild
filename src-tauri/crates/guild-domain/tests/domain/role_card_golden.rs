//! 役割カード（段2）を入れても、初日のシステムプロンプトは段1 と1文字も変わらない。
//! golden は段1（c07b9b2a）の文面に、「タグ」を外して「役割」の行を足した変更、発案者の廃止とレビュアーへの改名を入れたもの。`GUILD_WRITE_GOLDEN=1` で書き直せる（文面を意図して変えたときだけ）。

use std::path::PathBuf;

use guild_domain::agent::{effective_permissions, retired_role_texts, Agent, Permissions};
use guild_domain::channel::Channel;
use guild_domain::locale::Language;
use guild_domain::profile::Profile;
use guild_domain::prompt::{build_system_prompt, PromptContext};

use super::support::{agent_at, channel};

fn cast() -> Vec<Agent> {
    let mut free = agent_at("free", "worker", "フリー", 4);
    free.tags = vec!["研究".to_owned(), "作業者".to_owned()];
    // 1.0.34 までの発案者のまま残っている人（いまは役割なし。担当の書き出しは本人の文として出さない）
    let mut idea = agent_at("idea", "worker", "アイデア", 3);
    idea.tags = vec!["発案者".to_owned()];
    idea.role = retired_role_texts().remove(0);
    idea.permissions = Permissions { write_anywhere: false, ..idea.permissions };
    vec![
        agent_at("boss", "manager", "ボス", 0),
        agent_at("haru", "worker", "ハル", 1),
        agent_at("logica", "expert", "ロジカ", 2),
        idea,
        free,
    ]
}

/// rows=true なら移行と同じく全員に既定の行を入れたチャンネル、false なら行のないチャンネル
fn lobby(agents: &[Agent], rows: bool) -> Channel {
    let mut lobby = channel("c1", &["me", "boss", "haru", "logica", "idea", "free"]);
    if rows {
        lobby.roles = agents.iter().map(Agent::default_channel_role).collect();
    }
    lobby
}

fn prompt(subject: &Agent, agents: &[Agent], channel: &Channel) -> String {
    let me = Profile::default();
    let ctx = PromptContext {
        agent: subject,
        permissions: effective_permissions(subject, None),
        channel,
        agents,
        backends: &[],
        me: &me,
        skills: &[],
        memory: "",
        now_label: "2026年12月25日(金) 21:30",
        time_label: &|_| String::new(),
        attachment_path: &|_, attachment| format!("/guild/attachments/c1/{}", attachment.file_name()),
        delegation: None,
        language: Language::Ja,
        worktree_home: "/guild/worktrees",
        consolidation: &[],
    };
    build_system_prompt(&ctx)
}

fn golden(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/domain/role_card_golden").join(format!("{name}.txt"))
}

#[test]
fn the_first_day_prompt_is_the_same_as_stage_one() {
    let agents = cast();
    for rows in [false, true] {
        let channel = lobby(&agents, rows);
        for subject in &agents {
            let text = prompt(subject, &agents, &channel);
            let path = golden(subject.id.as_str());
            if std::env::var_os("GUILD_WRITE_GOLDEN").is_some() {
                std::fs::write(&path, &text).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
                continue;
            }
            let expected = std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
            assert_eq!(text, expected, "{}（行あり: {rows}）", subject.id.as_str());
        }
    }
}
