//! テストで使うバックエンドの申告。

use guild_domain::agent::Permissions;
use guild_domain::backend::{BackendInfo, BackendSetup, BackendStatus, LoginSpec};

impl super::runtime::FakeRuntime {
    pub fn with_backend(id: &str) -> Self {
        let runtime = Self::default();
        runtime.backends.lock().push(ready_backend(id));
        runtime
    }
}

pub fn ready_backend(id: &str) -> BackendInfo {
    let all = Permissions {
        web_search: true,
        web_fetch: true,
        read_files: true,
        read_anywhere: false,
        write_files: true,
        write_anywhere: true,
        run_commands: true,
        skills: true,
    };
    BackendInfo {
        id: id.to_owned(),
        label: id.to_owned(),
        models: Vec::new(),
        default_model: String::new(),
        capabilities: all,
        status: BackendStatus::Ready,
        status_message: String::new(),
        options: Vec::new(),
        permission_rules: Vec::new(),
        strict_permission_rules: Vec::new(),
        leak_risks: Vec::new(),
        unrestricted: Vec::new(),
        required_permissions: Vec::new(),
        legacy_read_with_outside_write: false,
        mid_run_post: None,

        tools_option: None,
        local: false,
        frame_generation: false,
        background_generation: false,
        theme_generation: false,
        setup: BackendSetup {
            login: Some(LoginSpec {
                label: "ログイン".to_owned(), waiting: "ログインを待っています".to_owned()
            }),
            ..BackendSetup::default()
        },
    }
}
