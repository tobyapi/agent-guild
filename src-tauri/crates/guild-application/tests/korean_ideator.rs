#[allow(dead_code, unused_imports)]
#[path = "app/support/mod.rs"]
mod support;

use guild_domain::agent::templates;
use guild_domain::locale::{set_current, Language};
use support::{input, TestApp};

#[tokio::test]
async fn korean_ideator_is_saved_with_its_default_tag_and_starts_as_the_ideator_role() {
    set_current(Language::Ko);
    let app = TestApp::new();
    let lobby = app.services.channels.create_lobby("로비", "", &[]).unwrap();
    let raw = input("ideator", "모래");
    assert_eq!(raw.tags, ["아이디어담당"]);

    let saved = app.services.agents.create(raw).unwrap();
    let agents = app.store.agents.lock();
    assert_eq!(agents.len(), 1);
    assert_eq!(agents[0].id, saved.id);
    assert_eq!(agents[0].tags, ["아이디어담당"]);
    drop(agents);
    // 先頭タグは新しく作った人の役割カードを決めるだけ。以後の役割はチャンネルの行で変える。
    let channels = app.store.channels.lock();
    let row = channels.iter().find(|c| c.id == lobby.id).unwrap().role_of(&saved.id).cloned();
    drop(channels);
    assert_eq!(row.and_then(|row| row.role).as_deref(), Some("role-ideator"));

    // Both UI regression tests use the Korean templates returned by the domain.
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("../../../../contracts/ipc/templates-ko.json")).unwrap();
    assert_eq!(serde_json::to_value(templates()).unwrap(), fixture);
}
