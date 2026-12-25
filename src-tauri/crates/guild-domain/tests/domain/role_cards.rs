//! 役割カード（段2）: そのチャンネルの役割の行からカードを引き、本文を必ずプロンプトに入れる。

use guild_domain::agent::{find_role_card, role_cards, templates, Agent, Permissions};
use guild_domain::channel::{Channel, ChannelRole};
use guild_domain::locale::Language;
use guild_domain::profile::Profile;
use guild_domain::prompt::{build_system_prompt, PromptContext};
use guild_domain::skill::expert_collaboration;

use super::support::{agent_at, channel};

fn prompt_in(subject: &Agent, channel: &Channel, permissions: Permissions) -> String {
    let me = Profile::default();
    let agents = [subject.clone()];
    let ctx = PromptContext {
        agent: subject,
        permissions,
        channel,
        agents: &agents,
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

fn with_role(subject: &Agent, role: Option<&str>) -> Channel {
    let mut lobby = channel("c1", &["me", subject.id.as_str()]);
    lobby.roles = vec![ChannelRole { role: role.map(str::to_owned), ..subject.default_channel_role() }];
    lobby
}

const MANAGER_LINE: &str = "マネージャーとして人間のユーザーに返答するときは";

#[test]
fn every_template_has_a_card_and_the_default_row_names_it() {
    assert_eq!(role_cards().len(), templates().len());
    for template in templates() {
        let subject = agent_at("a", &template.id, "エー", 0);
        let card = subject.default_role_card().unwrap_or_else(|| panic!("{} のカードがない", template.id));
        assert_eq!(subject.default_channel_role().role.as_deref(), Some(card.name));
        assert_eq!(card.summary(), template.defaults.role, "基本の役割文は役割表のまま");
    }
}

#[test]
fn stage_one_template_ids_read_as_card_names() {
    for template in templates() {
        let card = find_role_card(&template.id).map(|card| card.name);
        assert_eq!(card, find_role_card(&format!("role-{}", template.id)).map(|card| card.name));
        assert!(card.is_some(), "{}", template.id);
    }
    assert!(find_role_card("unknown").is_none());
}

#[test]
fn the_expert_card_body_is_the_expert_collaboration_skill_body() {
    let Some(card) = find_role_card("role-expert") else { panic!("role-expert がない") };
    assert_eq!(card.body, expert_collaboration::body());
}

#[test]
fn the_channel_row_decides_the_card_not_the_first_tag() {
    let worker = agent_at("w", "worker", "ワーカー", 0);
    let as_worker = prompt_in(&worker, &with_role(&worker, None), worker.permissions);
    assert!(!as_worker.contains("- 基本の役割:"), "役割なしの行なら基本の役割もカード本文もない");

    let as_manager = prompt_in(&worker, &with_role(&worker, Some("role-manager")), worker.permissions);
    assert!(as_manager.contains(MANAGER_LINE));
    assert!(!prompt_in(&worker, &with_role(&worker, Some("role-worker")), worker.permissions).contains(MANAGER_LINE));

    let as_expert = prompt_in(&worker, &with_role(&worker, Some("role-expert")), worker.permissions);
    assert!(as_expert.contains("# 専門家としての協働"));
    assert!(!as_expert.contains("## 相談・レビューへの答え方"), "専門家のカードは答え方の節の代わり");
}

#[test]
fn the_card_reaches_the_prompt_without_the_skills_permission() {
    let boss = agent_at("boss", "manager", "ボス", 0);
    let none = Permissions { skills: false, ..Permissions::default() };
    let text = prompt_in(&boss, &with_role(&boss, Some("manager")), none);
    assert!(text.contains(MANAGER_LINE), "段1 の id のままの行でも、スキルの権限がなくてもカードが入る");
    assert!(text.contains("- 基本の役割:"));
}
