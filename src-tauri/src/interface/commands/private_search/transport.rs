use std::time::Duration;

use reqwest::{redirect::Policy, Client, StatusCode};
use serde_json::{json, Value};

use super::result::render;

const MAX_RESPONSE: usize = 4 * 1024 * 1024;

fn request_body(question: &str) -> Value {
    json!({
        "contents": [{ "role": "user", "parts": [{ "text": question }] }],
        "tools": [{ "googleSearch": {} }],
        "generationConfig": { "candidateCount": 1, "maxOutputTokens": 16384 }
    })
}

/// On macOS the runner's credential store is environment-only (credentials/store.ts).
pub(super) async fn search(model: &str, question: &str) -> Result<String, &'static str> {
    let key = std::env::var("GEMINI_API_KEY").map_err(|_| "key")?;
    let key = key.trim();
    if key.is_empty() || key.len() > 2560 || key.contains(['\r', '\n', '\0']) {
        return Err("key");
    }
    let endpoint = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
    send(client(true)?, &endpoint, key, question).await
}

fn client(https_only: bool) -> Result<Client, &'static str> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    Client::builder()
        .https_only(https_only)
        .redirect(Policy::none())
        .retry(reqwest::retry::never())
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|_| "network")
}

async fn send(client: Client, endpoint: &str, key: &str, question: &str) -> Result<String, &'static str> {
    let mut response = client
        .post(endpoint)
        .header("x-goog-api-key", key)
        .header("content-type", "application/json")
        .body(request_body(question).to_string())
        .send()
        .await
        .map_err(|_| "network")?;
    match response.status() {
        StatusCode::OK => (),
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => return Err("auth"),
        StatusCode::TOO_MANY_REQUESTS => return Err("quota"),
        _ => return Err("network"),
    }
    if response.content_length().is_some_and(|n| n > MAX_RESPONSE as u64) {
        return Err("invalid");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        if chunk.len() > MAX_RESPONSE - bytes.len() {
            return Err("invalid");
        }
        bytes.extend_from_slice(&chunk);
    }
    render(&serde_json::from_slice(&bytes).map_err(|_| "invalid")?).ok_or("invalid")
}

#[cfg(test)]
mod tests {
    use super::*;
    mod wire;
    #[test]
    fn one_question_and_one_tool() {
        let body = request_body("日本語🦆");
        assert_eq!(body["contents"], json!([{"role":"user","parts":[{"text":"日本語🦆"}]}]));
        assert_eq!(body["tools"], json!([{"googleSearch":{}}]));
        assert_eq!(body.as_object().map(|o| o.len()), Some(3));
    }
}
