//! Windows での Claude の Bash の追加同意を、画面とランナーが使う契約と照合する。
use super::support::{agent, backend, input, ALL};
use guild_domain::agent::{effective_permissions, normalize_agent_input};

#[test]
fn windows_bash_requires_both_saved_permission_and_separate_consent() {
    let mut info = backend("claude");
    let key = guild_domain::backend::WINDOWS_BASH_OPTION;
    let option: guild_domain::backend::OptionSpec =
        serde_json::from_str(include_str!("../../../../../contracts/behavior/windows-bash.json")).unwrap();
    assert_eq!(option.key, key);
    info.options.push(option);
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
