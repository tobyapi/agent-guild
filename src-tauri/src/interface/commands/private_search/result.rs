//! Validate a complete candidate before giving any content to the private renderer.
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, BTreeSet};

use dom_query::Document;
use serde_json::Value;
use tauri::Url;

fn escape(value: &str) -> String {
    value.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn web_link(raw: &str) -> Option<&str> {
    let url = Url::parse(raw).ok()?;
    (matches!(url.scheme(), "https" | "http")
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(raw)
}

fn suggestions(raw: &str) -> Option<String> {
    if raw.len() > 256 * 1024 {
        return None;
    }
    let doc = Document::from(raw);
    let links = doc.select("a");
    if links.is_empty() {
        return None;
    }
    for link in links.iter() {
        web_link(&link.attr("href")?)?;
    }
    // Only passive markup used by the search chips and inline Google logo. CSP independently
    // denies all requests. Unknown markup cannot silently produce a partial result.
    for node in doc.select("*").nodes() {
        let name = node.node_name()?;
        if !matches!(
            name.as_ref(),
            "html"
                | "head"
                | "body"
                | "style"
                | "div"
                | "span"
                | "a"
                | "p"
                | "svg"
                | "path"
                | "g"
                | "circle"
                | "rect"
                | "title"
                | "br"
        ) {
            return None;
        }
        if name.as_ref() == "style" && !local_css(&node.text()) {
            return None;
        }
        for attr in node.attrs() {
            let key = attr.name.local.as_ref();
            if key.starts_with("on")
                || matches!(key, "src" | "srcset" | "ping" | "download" | "autofocus" | "contenteditable")
                || (key == "href" && name.as_ref() != "a")
                || (key == "style" && !local_css(&attr.value))
            {
                return None;
            }
        }
    }
    // Serialize parsed nodes so unbalanced markup cannot close the host template.
    Some(format!("{}{}", doc.select("head").inner_html(), doc.select("body").inner_html()))
}

fn local_css(css: &str) -> bool {
    let css = css.to_ascii_lowercase();
    !css.contains("@import") && !css.contains("url(") && !css.contains(":host") && !css.contains("::slotted")
}

fn optional_index(value: Option<&Value>) -> Option<usize> {
    match value {
        None => Some(0),
        Some(value) => value.as_u64()?.try_into().ok(),
    }
}

type Citations = BTreeMap<(usize, usize), BTreeSet<usize>>;
fn citations(metadata: &Value, parts: &[Value], chunks: &[Value]) -> Option<Citations> {
    let mut links = Citations::new();
    if let Some(supports) = metadata.get("groundingSupports") {
        for support in supports.as_array()? {
            let segment = support.get("segment")?;
            let part = optional_index(segment.get("partIndex"))?;
            if parts.get(part)?.get("thought") == Some(&Value::Bool(true)) {
                continue;
            }
            let text = parts.get(part)?.get("text")?.as_str()?;
            let start = optional_index(segment.get("startIndex"))?;
            let end: usize = segment.get("endIndex")?.as_u64()?.try_into().ok()?;
            let span = text.get(start..end)?;
            if segment.get("text").is_some_and(|value| value.as_str() != Some(span)) {
                return None;
            }
            for n in support.get("groundingChunkIndices")?.as_array()? {
                let n: usize = n.as_u64()?.try_into().ok()?;
                chunks.get(n)?;
                links.entry((part, end)).or_default().insert(n);
            }
        }
    }
    Some(links)
}

pub(super) fn render(response: &Value) -> Option<String> {
    if response.pointer("/promptFeedback/blockReason").is_some() {
        return None;
    }
    let [candidate] = response.get("candidates")?.as_array()?.as_slice() else { return None };
    if candidate.pointer("/content/role").is_some_and(|v| v != "model") {
        return None;
    }
    if candidate.get("finishReason")?.as_str()? != "STOP" {
        return None;
    }
    let parts = candidate.pointer("/content/parts")?.as_array()?;
    let metadata = candidate.get("groundingMetadata")?;
    let chips = suggestions(metadata.pointer("/searchEntryPoint/renderedContent")?.as_str()?)?;
    let chunks = match metadata.get("groundingChunks") {
        Some(v) => v.as_array()?.as_slice(),
        None => &[],
    };
    let mut sources = Vec::new();
    for chunk in chunks {
        let web = chunk.get("web")?;
        let url = web_link(web.get("uri")?.as_str()?)?;
        let title = web.get("title").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(url);
        sources.push((escape(url), escape(title)));
    }
    let links = citations(metadata, parts, chunks)?;
    let answer = linked_answer(parts, &links, &sources)?;
    let sources =
        sources.into_iter().map(|(url, title)| format!(r#"<li><a href="{url}">{title}</a></li>"#)).collect::<String>();
    Some(format!(
        r#"<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><style>body{{font:16px -apple-system,sans-serif;margin:18px;color:CanvasText;background:Canvas;color-scheme:light dark}}article{{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}}a{{color:LinkText}}</style><article>{answer}</article><div id="suggestions"><template shadowrootmode="open">{chips}</template></div><ol>{sources}</ol>"#
    ))
}

fn linked_answer(parts: &[Value], links: &Citations, sources: &[(String, String)]) -> Option<String> {
    let mut answer = String::new();
    for (i, part) in parts.iter().enumerate() {
        if part.get("thought") == Some(&Value::Bool(true)) {
            continue;
        }
        let text = part.get("text")?.as_str()?;
        let mut last = 0;
        for (&(_, end), indices) in links.range((i, 0)..=(i, usize::MAX)) {
            answer.push_str(&escape(text.get(last..end)?));
            for &n in indices {
                if answer.len() > 4 * 1024 * 1024 {
                    return None;
                }
                answer.push_str(&format!(
                    r#"<sup><a href="{}" title="{}">[{}]</a></sup>"#,
                    sources[n].0,
                    sources[n].1,
                    n + 1
                ));
            }
            last = end;
        }
        answer.push_str(&escape(text.get(last..)?));
    }
    if answer.trim().is_empty() {
        return None;
    }

    Some(answer)
}
