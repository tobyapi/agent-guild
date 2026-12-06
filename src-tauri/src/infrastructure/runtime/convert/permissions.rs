//! Permission types at the runner boundary.

use guild_domain::agent::{PermissionKey, Permissions};
use guild_domain::backend::PermissionRule;
use runner_client as runner;

pub(super) fn rule(rule: runner::PermissionRule) -> PermissionRule {
    PermissionRule { when: key(rule.when), requires: rule.requires.into_iter().map(key).collect() }
}

pub(super) fn runner_key(key: PermissionKey) -> runner::PermissionKey {
    match key {
        PermissionKey::WebSearch => runner::PermissionKey::WebSearch,
        PermissionKey::WebFetch => runner::PermissionKey::WebFetch,
        PermissionKey::ReadFiles => runner::PermissionKey::ReadFiles,
        PermissionKey::ReadAnywhere => runner::PermissionKey::ReadAnywhere,
        PermissionKey::WriteFiles => runner::PermissionKey::WriteFiles,
        PermissionKey::WriteAnywhere => runner::PermissionKey::WriteAnywhere,
        PermissionKey::RunCommands => runner::PermissionKey::RunCommands,
        PermissionKey::Skills => runner::PermissionKey::Skills,
    }
}

pub(super) fn key(key: runner::PermissionKey) -> PermissionKey {
    match key {
        runner::PermissionKey::WebSearch => PermissionKey::WebSearch,
        runner::PermissionKey::WebFetch => PermissionKey::WebFetch,
        runner::PermissionKey::ReadFiles => PermissionKey::ReadFiles,
        runner::PermissionKey::ReadAnywhere => PermissionKey::ReadAnywhere,
        runner::PermissionKey::WriteFiles => PermissionKey::WriteFiles,
        runner::PermissionKey::WriteAnywhere => PermissionKey::WriteAnywhere,
        runner::PermissionKey::RunCommands => PermissionKey::RunCommands,
        runner::PermissionKey::Skills => PermissionKey::Skills,
    }
}

pub(super) fn permissions_from(p: runner::Permissions) -> Permissions {
    Permissions {
        web_search: p.web_search,
        web_fetch: p.web_fetch,
        read_files: p.read_files,
        read_anywhere: p.read_anywhere,
        write_files: p.write_files,
        write_anywhere: p.write_anywhere,
        run_commands: p.run_commands,
        skills: p.skills,
    }
}

pub(super) fn permissions_to(p: Permissions) -> runner::Permissions {
    runner::Permissions {
        web_search: p.web_search,
        web_fetch: p.web_fetch,
        read_files: p.read_files,
        read_anywhere: p.read_anywhere,
        write_files: p.write_files,
        write_anywhere: p.write_anywhere,
        run_commands: p.run_commands,
        skills: p.skills,
    }
}
