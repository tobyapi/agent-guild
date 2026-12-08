use crate::support::{backends::ready_backend, input, TestApp};
use guild_domain::author::MemberId;
use serde_json::json;

#[tokio::test]
async fn private_search_reads_current_membership_model_and_grants_without_creating_a_job() {
    let app = TestApp::new();
    let mut backend = ready_backend("gemini");
    backend.default_model = "gemini-4-hydrogen".into();
    backend.models.push(
        serde_json::from_value(json!({"id":backend.default_model,"label":"Hydrogen",
        "description":"","efforts":[],"defaultEffort":null,"tools":true}))
        .unwrap(),
    );
    let provider: serde_json::Value =
        serde_json::from_str(include_str!("../../../../../contracts/behavior/search-provider.json")).unwrap();
    backend.options.push(serde_json::from_value(provider["option"].clone()).unwrap());
    app.runtime.backends.lock().push(backend);
    let mut settings = input("worker", "private");
    settings.backend = "gemini".into();
    let agent = app.services.agents.create(settings.clone()).unwrap();
    let channel = app.channel("test", &[&agent]);
    let model = || app.services.agents.private_search_model(&agent.id, &channel.id);
    assert_eq!(model().as_deref(), Some("gemini-4-hydrogen"));
    settings.backend_options.insert("searchProvider".into(), json!("Off"));
    app.services.agents.update(&agent.id, settings.clone()).unwrap();
    assert!(model().is_none());
    settings.backend_options.clear();
    settings.permissions = Some(guild_domain::agent::Permissions::default());
    app.services.agents.update(&agent.id, settings.clone()).unwrap();
    assert!(model().is_none());
    settings.permissions = Some(agent.permissions);
    app.services.agents.update(&agent.id, settings).unwrap();
    assert!(model().is_some());
    app.services.channels.remove_member(&channel.id, &MemberId::Agent(agent.id.clone())).await.unwrap();
    assert!(model().is_none());
    assert!(app.runtime.requests.lock().is_empty());
}
