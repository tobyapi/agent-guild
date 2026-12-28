//! エージェント: 入力規則・名前の一意性・テンプレート・実効権限。

use guild_domain::agent::{
    effective_permissions, ensure_unique_name, find_template, normalize_agent_input, role_template, templates, Agent,
    PermissionKey, UnmentionedPolicy,
};
use guild_domain::backend::PermissionRule;
use guild_domain::ids::AgentId;

use super::support::{agent, backend, input, WORKER};

#[test]
fn trims_and_accepts_a_valid_input() {
    let mut raw = input("worker", "  ハル ");
    raw.backend = " claude ".to_owned();
    let normalized = normalize_agent_input(raw, None).map(|i| (i.name, i.backend));
    assert_eq!(normalized, Ok(("ハル".to_owned(), "claude".to_owned())));
}

#[test]
fn rejects_invalid_names() {
    let too_long = "あ".repeat(33);
    for name in ["  ", "@ハル", "ハ＠ル", "ハ ル", "ハ\u{3000}ル", too_long.as_str()] {
        assert!(normalize_agent_input(input("worker", name), None).is_err(), "{name}");
    }
}

#[test]
fn rejects_short_intervals_and_missing_backend() {
    let mut fast = input("worker", "ハル");
    fast.autonomy_interval_min = 4;
    let error = normalize_agent_input(fast, None).expect_err("4分");
    assert_eq!(error.field(), Some("autonomyIntervalMin"));
    let mut no_backend = input("worker", "ハル");
    no_backend.backend = " ".to_owned();
    let error = normalize_agent_input(no_backend, None).expect_err("バックエンドなし");
    assert_eq!(error.field(), Some("backend"));
}

#[test]
fn role_defaults_ignore_the_backend() {
    let mut codex = backend("codex");
    codex.permission_rules =
        vec![PermissionRule { when: PermissionKey::WriteFiles, requires: vec![PermissionKey::RunCommands] }];
    let raw = input("worker", "ソラ");
    assert_eq!(guild_domain::agent::role_permissions(&normalize_agent_input(raw, Some(&codex)).unwrap().tags), WORKER);
    // バックエンドに道具がなくても、権限（役割で決まる）は変わらない。変わるのは実際に使える操作だけ
    codex.capabilities.run_commands = false;
    assert_eq!(
        guild_domain::agent::role_permissions(
            &normalize_agent_input(input("worker", "ソラ"), Some(&codex)).unwrap().tags
        ),
        WORKER
    );
    let mut sora = agent("sora", "worker", "ソラ");
    sora.backend = "codex".to_owned();
    let usable = effective_permissions(&sora, Some(&codex));
    assert!(!usable.write_files && !usable.run_commands);
}

#[test]
fn restricted_roles_never_gain_outside_access_to_enable_commands() {
    let mut claude = backend("claude");
    claude.permission_rules =
        vec![PermissionRule { when: PermissionKey::RunCommands, requires: vec![PermissionKey::WriteAnywhere] }];
    // 役割の初期値のままの人と、本人の設定で Web だけを足した人
    for (role, web) in [("expert", false), ("manager", false), ("expert", true)] {
        let raw = input(role, "ハル");
        let permissions =
            guild_domain::agent::role_permissions(&normalize_agent_input(raw, Some(&claude)).unwrap().tags);
        assert!(!permissions.write_anywhere, "{role}: 役割にない許可は増えない");
        assert_eq!((permissions.web_search, permissions.web_fetch), (false, false));
        assert!(permissions.write_files && permissions.read_files && permissions.skills);
        // コマンドを隔離できないバックエンドでは、外への書き込みを足して使えるようにはせず、コマンドを使わない
        let mut subject = agent("a", role, "ハル");
        subject.permissions.web_search = web;
        subject.permissions.web_fetch = web;
        let usable = effective_permissions(&subject, Some(&claude));
        assert!(!usable.run_commands && !usable.write_anywhere, "{role}");
        assert_eq!((usable.web_search, usable.web_fetch), (web, web), "{role}");
        assert!(usable.write_files && usable.read_files && usable.skills, "{role}");
    }
    assert_eq!(
        guild_domain::agent::role_permissions(
            &normalize_agent_input(input("worker", "ハル"), Some(&claude)).unwrap().tags
        ),
        WORKER
    );
}

#[test]
fn autonomy_is_available_to_any_agent() {
    let mut expert = input("expert", "ロジカ");
    expert.autonomy_enabled = true;
    assert_eq!(normalize_agent_input(expert, None).map(|i| i.autonomy_enabled), Ok(true));
}

#[test]
fn names_are_unique_after_nfkc_and_case_folding() {
    let mut gone = agent("a2", "worker", "ソラ");
    gone.deleted_at = Some(1);
    let agents = vec![agent("a1", "worker", "Haru"), gone];
    assert!(ensure_unique_name("ｈａｒｕ", &agents, None, None).is_err());
    assert!(ensure_unique_name("HARU", &agents, Some(&AgentId::new("a1")), None).is_ok());
    assert!(ensure_unique_name("ソラ", &agents, None, None).is_ok(), "削除済みの名前は使える");
    assert!(ensure_unique_name("あなた", &agents, None, Some("あなた")).is_err(), "人間と同じ名前は不可");
}

#[test]
fn apply_keeps_identity_history_and_deletion() {
    let mut haru = Agent::new(AgentId::new("a1"), input("worker", "ハル"), 100);
    haru.last_autonomous_at = Some(500);
    haru.permissions.web_search = false;
    let permissions = haru.permissions;
    haru.apply(input("expert", "ハル2"));
    assert_eq!((haru.id.as_str(), haru.created_at, haru.last_autonomous_at), ("a1", 100, Some(500)));
    assert_eq!((haru.name.as_str(), haru.consultable, haru.deleted_at), ("ハル2", true, None));
    assert_eq!(haru.permissions, permissions);
}

#[test]
fn templates_match_the_design_table() {
    let ids: Vec<String> = templates().into_iter().map(|t| t.id).collect();
    assert_eq!(ids, ["worker", "expert", "manager"]);
    for template in templates() {
        assert_eq!(template.accent.as_deref(), Some(template.id.as_str()), "accent はテンプレート ID と同じ名前");
        assert_eq!(template.defaults.tags, vec![template.label.clone()]);
    }
    assert!(find_template("unknown").is_none());
}

#[test]
fn saved_tags_of_the_old_reviewer_name_resolve_to_the_renamed_role() {
    let reviewer = find_template("expert").unwrap();
    assert_eq!(reviewer.defaults.tags, ["レビュアー"]);
    for tag in ["専門家", "Expert", "专家", "專家", "전문가", "Reviewer", "评审者", "審查者", "리뷰어"]
    {
        assert_eq!(role_template(&[tag.to_owned()]), Some(reviewer.clone()), "{tag}");
    }
}

#[test]
fn saved_tags_of_the_retired_role_resolve_to_no_role() {
    assert!(find_template("ideator").is_none());
    for tag in ["発案者", "発想役", "Ideator", "创意者", "發想者", "아이디어담당"] {
        assert_eq!(role_template(&[tag.to_owned()]), None, "{tag}");
    }
}

#[test]
fn roles_start_with_their_default_permissions_and_response_policy() {
    let defaults = |id: &str| find_template(id).map(|t| t.defaults).unwrap();
    let (worker, expert, manager) = (defaults("worker"), defaults("expert"), defaults("manager"));
    assert_eq!(worker.permissions, WORKER);
    let workspace_only = guild_domain::agent::Permissions {
        web_search: false,
        web_fetch: false,
        read_anywhere: false,
        write_anywhere: false,
        ..WORKER
    };
    assert_eq!(expert.permissions, guild_domain::agent::Permissions { read_anywhere: true, ..workspace_only });
    assert_eq!(manager.permissions, guild_domain::agent::Permissions { read_anywhere: true, ..workspace_only });
    assert_eq!((worker.unmentioned, worker.consultable), (UnmentionedPolicy::Answer, false));
    assert_eq!((expert.unmentioned, expert.consultable), (UnmentionedPolicy::Fallback, true));
    assert_eq!(
        (manager.unmentioned, manager.can_delegate, manager.consultable),
        (UnmentionedPolicy::Lead, true, false)
    );
    assert_eq!(templates().iter().filter(|t| t.defaults.can_delegate).count(), 1, "割り振れるのはマネージャーだけ");
    assert_eq!(templates().iter().filter(|t| t.defaults.consultable).count(), 1, "相談相手はレビュアーだけ");
    assert!(templates().iter().all(|t| !t.defaults.autonomy_enabled), "勝手に会話を増やさない");
}

#[test]
fn effective_permissions_are_own_permissions_within_capabilities() {
    let sora = agent("sora", "worker", "ソラ");
    assert!(effective_permissions(&sora, None).run_commands);
    let mut info = backend("codex");
    let capabilities = &mut info.capabilities;
    capabilities.web_fetch = false;
    capabilities.run_commands = false;
    capabilities.write_anywhere = false;
    let effective = effective_permissions(&sora, Some(&info));
    assert!(!effective.web_fetch && !effective.run_commands, "バックエンドにない能力は使えない");
    assert!(!effective.write_anywhere);
    assert!(effective.write_files);
}
