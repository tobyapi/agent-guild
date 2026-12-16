//! UI・保存・実行が同じ役割の権限を使うことと、権限がバックエンドで変わらないことを、共有の実例で確かめる。
use super::support::{agent, backend, input, ALL, WORKER};
use guild_domain::agent::PermissionKey;
use guild_domain::agent::{effective_permissions, normalize_agent_input, Permissions};
use guild_domain::backend::{BackendInfo, PermissionRule};
use serde::Deserialize;

#[derive(Deserialize)]
struct Case {
    name: String,
    tags: Vec<String>,
    backend: String,
    /// 役割の権限（どのバックエンドでも同じ）
    permissions: Permissions,
    /// そのうち、このバックエンドで実際に使える操作
    usable: Permissions,
}

fn cases() -> Vec<Case> {
    serde_json::from_str(include_str!("../../../../../contracts/behavior/role-permissions.json"))
        .unwrap_or_else(|error| panic!("role-permissions.json を読めません: {error}"))
}

fn contains(outer: Permissions, inner: Permissions) -> bool {
    outer.intersect(inner) == inner
}

#[test]
fn windows_bash_requires_both_saved_permission_and_separate_consent() {
    let mut info = backend("claude");
    let key = "windowsUnsandboxedBash";
    info.options.push(guild_domain::backend::OptionSpec {
        key: key.into(),
        label: "Bash".into(),
        description: String::new(),
        value_type: guild_domain::backend::OptionType::Boolean,
        choices: vec![],
        default: false.into(),
    });
    let mut agent = agent("test", "worker", "Windows");
    agent.permissions = ALL;
    assert!(!effective_permissions(&agent, Some(&info)).run_commands);
    agent.backend_options.insert(key.into(), "true".into());
    assert!(!effective_permissions(&agent, Some(&info)).run_commands);
    let mut saved = input("worker", "Windows");
    saved.backend_options.insert(key.into(), true.into());
    agent.backend_options = normalize_agent_input(saved, Some(&info)).unwrap().backend_options;
    assert!(effective_permissions(&agent, Some(&info)).run_commands);
    agent.permissions.run_commands = false;
    assert!(!effective_permissions(&agent, Some(&info)).run_commands);
}

#[test]
fn ollama_search_uses_the_default_or_migrated_destination_only_when_permitted() {
    #[derive(Deserialize)]
    struct SearchCase {
        choice: Option<String>,
        grant: bool,
        usable: bool,
    }
    #[derive(Deserialize)]
    struct Fixture {
        option: guild_domain::backend::OptionSpec,
        cases: Vec<SearchCase>,
    }
    let fixture: Fixture =
        serde_json::from_str(include_str!("../../../../../contracts/behavior/search-provider.json")).unwrap();
    let mut info = backend("deepseek");
    info.options.push(fixture.option);
    let mut saved = input("worker", "Search");
    saved.backend_options.insert("searchProvider".into(), "Brave Search".into());
    let migrated = normalize_agent_input(saved, Some(&info)).unwrap();
    assert!(!migrated.backend_options.contains_key("searchProvider"));
    let mut agent = agent("search", "worker", "Search");
    for case in fixture.cases {
        agent.permissions.web_search = case.grant;
        agent.backend_options.clear();
        if let Some(choice) = case.choice {
            agent.backend_options.insert("searchProvider".into(), serde_json::Value::from(choice));
        }
        assert_eq!(effective_permissions(&agent, Some(&info)).web_search, case.usable);
    }
}

#[test]
fn role_permissions_follow_the_shared_examples() {
    let cases = cases();
    let snapshot: serde_json::Value =
        serde_json::from_str(include_str!("../../../../../contracts/ipc/snapshot.json")).unwrap();
    let backends: Vec<BackendInfo> = serde_json::from_value(snapshot["backends"].clone()).unwrap();
    for case in cases {
        let backend = backends.iter().find(|b| b.id == case.backend).unwrap();
        let mut raw = input("worker", "テスト");
        raw.tags = case.tags.clone();
        raw.backend = case.backend.clone();
        if case.backend == "ollama" {
            raw.backend_options.insert("enableTools".to_owned(), serde_json::json!(true));
        }
        let mut offline = raw.clone();
        offline.backend_options.clear();
        let unknown_backend =
            guild_domain::agent::role_permissions(&normalize_agent_input(offline, None).unwrap().tags);
        assert_eq!(unknown_backend, case.permissions, "{}: バックエンドが分からなくても同じ", case.name);
        assert_eq!(
            guild_domain::agent::role_permissions(&normalize_agent_input(raw, Some(backend)).unwrap().tags),
            case.permissions,
            "{}",
            case.name
        );
        let mut existing = agent("test", "worker", "テスト");
        existing.backend = case.backend.clone();
        if case.backend == "ollama" {
            existing.backend_options.insert("enableTools".to_owned(), serde_json::json!(true));
        }
        existing.tags = case.tags;
        existing.permissions = case.permissions;
        existing.legacy_permissions = true;
        assert_eq!(existing.behavior().permissions, case.permissions, "{}", case.name);
        assert_eq!(effective_permissions(&existing, Some(backend)), case.usable, "{}", case.name);
        // 個別にオフにしても、役割の既定から許可を補わない。
        existing.permissions = Permissions::default();
        assert_eq!(existing.behavior().permissions, Permissions::default(), "{}", case.name);
        assert_eq!(effective_permissions(&existing, Some(backend)), Permissions::default(), "{}", case.name);
        assert!(contains(case.permissions, case.usable), "{}: 使える操作は権限を超えない", case.name);
    }
}

#[test]
fn permissions_depend_on_the_role_and_never_on_the_backend() {
    let cases = cases();
    let backends: std::collections::BTreeSet<&str> = cases.iter().map(|case| case.backend.as_str()).collect();
    assert!(backends.len() >= 3, "複数のバックエンドの実例があること");
    for case in &cases {
        for other in cases.iter().filter(|other| other.tags == case.tags) {
            assert_eq!(case.permissions, other.permissions, "{} と {}", case.name, other.name);
        }
        // 保存する権限は、どのバックエンドを選んでも・能力や規則がどうであっても同じ
        for id in &backends {
            let mut info = backend(id);
            info.capabilities = Permissions::default();
            info.permission_rules =
                vec![PermissionRule { when: PermissionKey::ReadFiles, requires: vec![PermissionKey::WebSearch] }];
            let mut raw = input("worker", "テスト");
            raw.tags = case.tags.clone();
            raw.backend = (*id).to_owned();
            let saved = guild_domain::agent::role_permissions(&normalize_agent_input(raw, Some(&info)).unwrap().tags);
            assert_eq!(saved, case.permissions, "{} を {id} で保存", case.name);
        }
    }
}

#[test]
fn chained_dependencies_are_resolved_without_widening_access() {
    let mut info = backend("test");
    info.capabilities.run_commands = false;
    info.permission_rules = vec![
        PermissionRule { when: PermissionKey::WriteAnywhere, requires: vec![PermissionKey::WriteFiles] },
        PermissionRule { when: PermissionKey::WriteFiles, requires: vec![PermissionKey::RunCommands] },
    ];
    let effective = effective_permissions(&agent("test", "worker", "テスト"), Some(&info));
    assert!(!effective.write_anywhere && !effective.write_files && !effective.run_commands);
}

#[test]
fn a_tools_option_requires_explicit_opt_in_and_a_tool_capable_model() {
    use guild_domain::backend::{ModelSpec, OptionSpec, OptionType};
    use serde_json::json;
    let mut info = backend("ollama");
    info.tools_option = Some("enableTools".to_owned());
    info.default_model = "small".to_owned();
    info.models = vec![ModelSpec {
        id: "small".to_owned(),
        label: "small".to_owned(),
        description: String::new(),
        efforts: vec![],
        default_effort: None,
        tools: Some(true),
        access_programs: None,
    }];
    info.options = vec![OptionSpec {
        key: "enableTools".to_owned(),
        label: "tools".to_owned(),
        description: String::new(),
        value_type: OptionType::Boolean,
        choices: vec![],
        default: json!(false),
    }];
    let mut existing = agent("test", "worker", "テスト");
    existing.backend = "ollama".to_owned();
    existing.permissions = ALL;
    assert_eq!(effective_permissions(&existing, Some(&info)), Permissions::default());
    let mut raw = input("worker", "テスト");
    raw.backend = "ollama".to_owned();
    // 権限は役割のまま。道具を有効にするまでは、使える操作がないだけ
    assert_eq!(
        guild_domain::agent::role_permissions(&normalize_agent_input(raw.clone(), Some(&info)).unwrap().tags),
        WORKER
    );
    raw.backend_options.insert("enableTools".to_owned(), json!(true));
    assert_eq!(
        guild_domain::agent::role_permissions(&normalize_agent_input(raw.clone(), Some(&info)).unwrap().tags),
        WORKER
    );
    existing.backend_options = raw.backend_options.clone();
    assert_eq!(effective_permissions(&existing, Some(&info)), ALL);
    info.models[0].tools = Some(false);
    assert!(normalize_agent_input(raw, Some(&info)).is_err());
    assert_eq!(effective_permissions(&existing, Some(&info)), Permissions::default());
    // 申告が届いていない（ランナーが起動していない）あいだは、役割の権限のまま
    assert_eq!(effective_permissions(&existing, None), existing.behavior().permissions);
}

#[test]
fn an_unenforceable_opt_out_blocks_the_run_without_changing_saved_permissions() {
    let mut info = backend("codex");
    info.unrestricted = vec![PermissionKey::RunCommands];
    let mut configured = agent("test", "worker", "テスト");
    configured.permissions.run_commands = false;
    configured.explicit_permissions = vec![PermissionKey::RunCommands];
    assert_eq!(effective_permissions(&configured, Some(&info)), Permissions::default());
    assert!(configured.permissions.skills);
    configured.explicit_permissions = vec![PermissionKey::WebSearch];
    assert_eq!(effective_permissions(&configured, Some(&info)), configured.permissions);
}
