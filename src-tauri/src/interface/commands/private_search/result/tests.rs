use super::*;
use serde_json::json;

fn fixture() -> Value {
    json!({"candidates":[{"finishReason":"STOP","content":{"role":"model","parts":[
        {"thought":true,"text":"HIDDEN_THOUGHT"},{"text":"猫🐾<&"}
    ]},"groundingMetadata":{
        "groundingChunks":[{"web":{"uri":"https://example.org/a","title":"出典Ａ"}},{"web":{"uri":"https://example.org/b","title":"出典Ｂ"}}],
        "groundingSupports":[{"segment":{"partIndex":1,"startIndex":0,"endIndex":7,"text":"猫🐾"},"groundingChunkIndices":[1,0]}],
        "searchEntryPoint":{"renderedContent":"<style>.chip { padding: 6px; }</style><div><a class='chip' href='https://www.google.com/search?q=test'>猫を検索</a></div>"}
    }}]})
}

#[test]
fn complete_candidate_links_utf8_parts_and_escapes_text() {
    let html = render(&fixture()).unwrap();
    assert!(html.contains("猫🐾<sup>") && html.contains("[1]</a></sup>") && html.contains("[2]</a></sup>&lt;&amp;"));
    assert!(html.contains("猫を検索") && html.contains("出典Ａ") && html.contains("出典Ｂ"));
    assert!(!html.contains("HIDDEN_THOUGHT"));
}

#[test]
fn incomplete_candidate_or_unrenderable_suggestions_discard_everything() {
    for (path, value) in [
        ("/candidates/0/finishReason", json!("MAX_TOKENS")),
        ("/candidates/0/groundingMetadata/searchEntryPoint", Value::Null),
        ("/candidates/0/groundingMetadata/groundingSupports/0/segment/endIndex", json!(4)),
        ("/candidates/0/groundingMetadata/groundingSupports/0/groundingChunkIndices", json!([3])),
        ("/candidates/0/groundingMetadata/groundingChunks/0/web/uri", json!("file:///tmp/example")),
    ] {
        let mut response = fixture();
        *response.pointer_mut(path).unwrap() = value;
        assert!(render(&response).is_none());
    }
    for html in [
        "no suggestions",
        "<a href='about:blank'>a</a>",
        "<div><a href='https://example.org/'>a</a><iframe></iframe></div>",
        "<style>@import 'missing.css';</style><a href='https://example.org/'>a</a>",
    ] {
        assert!(suggestions(html).is_none());
    }
}
