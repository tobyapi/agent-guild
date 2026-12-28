//! 指示文の役割: 本人の人格の節・仲間の一覧・相談相手の一覧が、保存したタグではなくチャンネルの役割を示す。

use guild_domain::agent::{
    assigned_channel_role, effective_permissions, find_role_card, find_template, retired_role_texts, Agent,
};
use guild_domain::channel::Channel;
use guild_domain::locale::Language;
use guild_domain::profile::Profile;
use guild_domain::prompt::{build_system_prompt, PromptContext};

use super::support::{agent_at, channel};

/// 担当と得意分野が役割表の書き出しのままの作業者（作成画面で何も書かなかった人）
fn worker() -> Agent {
    let mut worker = agent_at("w", "worker", "ワーカー", 0);
    worker.role = summary("worker");
    worker.expertise = String::new();
    worker
}

fn summary(template: &str) -> String {
    find_template(template).unwrap_or_else(|| panic!("{template} がありません")).defaults.role
}

/// w の役割だけを変えたチャンネル（None は役割なし）
fn room(worker: &Agent, role: Option<&str>) -> Channel {
    let mut room = channel("c1", &["me", "w", "peer"]);
    room.roles = vec![assigned_channel_role(worker.id.clone(), role.and_then(find_role_card))];
    room
}

fn prompt(subject: &Agent, agents: &[Agent], channel: &Channel) -> String {
    let me = Profile::default();
    build_system_prompt(&PromptContext {
        agent: subject,
        permissions: effective_permissions(subject, None),
        channel,
        agents,
        backends: &[],
        me: &me,
        skills: &[],
        memory: "",
        now_label: "",
        time_label: &|_| String::new(),
        attachment_path: &|_, _| String::new(),
        delegation: None,
        language: Language::Ja,
        worktree_home: "/guild/worktrees",
        consolidation: &[],
    })
}

/// 本人の人格の節（最初の空行まで）と、仲間の一覧でのその人の行
fn views(worker: Agent, role: Option<&str>) -> (String, String) {
    let room = room(&worker, role);
    // 仲間の役割の文が混ざらないよう、見る側は役割なし・自由な文にする
    let mut peer = agent_at("peer", "worker", "仲間", 1);
    peer.tags = Vec::new();
    let agents = [worker, peer];
    let [worker, peer] = &agents;
    let own = prompt(worker, &agents, &room).split("\n\n").next().unwrap_or_default().to_owned();
    let seen = prompt(peer, &agents, &room);
    let line = seen.lines().find(|line| line.starts_with("- @ワーカー（")).unwrap_or_default().to_owned();
    (own, line)
}

#[test]
fn a_worker_moved_to_manager_is_a_manager_to_itself_and_to_peers() {
    let (own, line) = views(worker(), Some("manager"));
    let duty = summary("manager");
    assert_eq!(
        own,
        format!(
            "あなたは「ワーカー」です。\n- 役割: マネージャー\n- 基本の役割: {duty}\n- 性格: まじめ\n- 口調: 丁寧語"
        )
    );
    assert!(line.starts_with(&format!("- @ワーカー（役割: マネージャー／担当: {duty}／できること: ")), "{line}");
    for text in [own, line] {
        assert!(!text.contains("作業者") && !text.contains(&summary("worker")), "{text}");
    }
}

#[test]
fn an_agent_without_a_role_says_so_and_shows_no_default_duty() {
    let (own, line) = views(worker(), None);
    assert_eq!(own, "あなたは「ワーカー」です。\n- 役割: なし\n- 性格: まじめ\n- 口調: 丁寧語");
    assert!(line.starts_with("- @ワーカー（役割: なし／できること: "), "{line}");
}

#[test]
fn saved_tags_never_reach_the_prompt() {
    let mut subject = worker();
    subject.tags = ["worker", "実装", "専門家", "작업자", "作業者見習い"].map(str::to_owned).to_vec();
    for role in [Some("manager"), None] {
        let (own, line) = views(subject.clone(), role);
        for text in [own, line] {
            for tag in ["タグ", "実装", "専門家", "작업자", "作業者見習い"] {
                assert!(!text.contains(tag), "{tag}: {text}");
            }
        }
    }
}

#[test]
fn a_duty_written_by_the_user_is_kept() {
    let mut subject = worker();
    subject.role = format!("{}。リリースも見る", summary("worker"));
    let (own, line) = views(subject.clone(), Some("manager"));
    assert!(own.contains(&format!("- 担当: {}\n", subject.role)), "{own}");
    assert!(line.contains(&format!("／担当: {}／", subject.role)), "{line}");
    let (own, line) = views(subject.clone(), None);
    assert!(own.contains(&format!("- 担当: {}\n", subject.role)), "{own}");
    assert!(line.contains(&format!("（役割: なし／担当: {}／", subject.role)), "{line}");
}

#[test]
fn a_default_duty_saved_in_another_language_is_not_the_users_own() {
    let mut subject = worker();
    subject.role =
        "Carry research, creation, implementation, and testing through as one continuous job and finish it".to_owned();
    let (own, line) = views(subject, Some("expert"));
    assert!(!own.contains("- 担当: ") && !line.contains("Carry research"), "{own}\n{line}");
    assert!(line.contains(&format!("／担当: {}／", summary("expert"))), "{line}");
}

/// 発案者だった人: 担当の書き出し（どの言語でも）は利用者の文ではないので、役割なしなら出さない
#[test]
fn a_default_duty_of_the_retired_role_is_not_shown() {
    let texts = retired_role_texts();
    assert_eq!(texts.len(), 5, "5言語");
    for text in texts {
        let mut subject = worker();
        subject.tags = vec!["発案者".to_owned()];
        subject.role = text.clone();
        for role in [None, Some("worker")] {
            let (own, line) = views(subject.clone(), role);
            assert!(!own.contains(&text) && !line.contains(&text), "{own}\n{line}");
        }
        subject.role = format!("{text}。名前も考える");
        let (own, line) = views(subject.clone(), None);
        assert!(own.contains(&subject.role) && line.contains(&subject.role), "書き足した文は残す: {own}\n{line}");
    }
}

/// マネージャーとして作り、担当も得意分野も書き換えていない人
fn manager() -> Agent {
    let mut manager = agent_at("w", "manager", "ワーカー", 0);
    manager.role = summary("manager");
    manager.expertise = expertise("manager");
    manager
}

fn expertise(template: &str) -> String {
    find_template(template).unwrap_or_else(|| panic!("{template} がありません")).defaults.expertise
}

#[test]
fn a_default_expertise_leaves_with_the_role_it_came_from() {
    let field = expertise("manager");
    assert!(!field.is_empty());
    let (own, line) = views(manager(), Some("manager"));
    assert!(own.contains(&format!("- 得意分野: {field}\n")), "{own}");
    assert!(line.contains(&format!("／得意分野: {field}／")), "{line}");
    for role in [Some("worker"), None] {
        let (own, line) = views(manager(), role);
        assert!(!own.contains("得意分野") && !line.contains("得意分野"), "{own}\n{line}");
    }
}

#[test]
fn a_default_expertise_saved_in_another_language_follows_the_channel_role() {
    let mut subject = manager();
    subject.expertise = "Deciding direction, priorities, and assignments, and integrating results".to_owned();
    let (own, line) = views(subject.clone(), Some("worker"));
    assert!(!own.contains("得意分野") && !line.contains("得意分野"), "{own}\n{line}");
    let (own, line) = views(subject, Some("manager"));
    assert!(own.contains(&format!("- 得意分野: {}\n", expertise("manager"))), "{own}");
    assert!(line.contains(&format!("／得意分野: {}／", expertise("manager"))), "{line}");
}

#[test]
fn an_expertise_written_by_the_user_is_kept() {
    let mut subject = manager();
    subject.expertise = format!("{}とリリース", expertise("manager"));
    for role in [Some("worker"), None] {
        let (own, line) = views(subject.clone(), role);
        assert!(own.contains(&format!("- 得意分野: {}\n", subject.expertise)), "{own}");
        assert!(line.contains(&format!("／得意分野: {}／", subject.expertise)), "{line}");
    }
}

#[test]
fn an_empty_expertise_is_not_filled_in() {
    let (own, line) = views(worker(), Some("manager"));
    assert!(!own.contains("得意分野") && !line.contains("得意分野"), "{own}\n{line}");
}

#[test]
fn the_consultant_list_drops_a_default_expertise_and_keeps_the_users_own() {
    let mut subject = manager();
    let room = room(&subject, Some("expert"));
    let list_line = |subject: &Agent| {
        let agents = [subject.clone(), agent_at("peer", "worker", "仲間", 1)];
        let seen = prompt(&agents[1], &agents, &room);
        seen.lines().find(|line| line.starts_with("- @ワーカー: ")).unwrap_or_default().to_owned()
    };
    assert_eq!(list_line(&subject), format!("- @ワーカー: {}", summary("expert")));
    subject.expertise = "決済の設計".to_owned();
    assert_eq!(list_line(&subject), "- @ワーカー: 決済の設計");
}

#[test]
fn the_consultant_list_shows_the_duty_of_the_channel_role() {
    let worker = worker();
    let room = room(&worker, Some("expert"));
    let agents = [worker, agent_at("peer", "worker", "仲間", 1)];
    let seen = prompt(&agents[1], &agents, &room);
    assert!(seen.contains(&format!("- @ワーカー: {}\n", summary("expert"))), "{seen}");
}
