//! 投稿時に確定する申告と、直前の投稿以降の専用読込記録。使用の証明ではない。
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillUsage {
    pub declared: Vec<String>,
    pub loaded: Vec<String>,
    pub supported: bool,
    pub run_id: Option<String>,
    /// Older metadata has no interval. Do not invent provenance when reading it.
    #[serde(default)]
    pub interval: Option<SkillInterval>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillInterval {
    pub version: u8,
    pub agent_id: String,
    pub start: u64,
    pub end: u64,
    pub incomplete: bool,
    #[serde(default)]
    pub observations: Vec<SkillRead>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillRead {
    pub name: String,
    pub tool_call_id: String,
    /// Runner-issued order, not a model-provider sequence.
    pub sequence: u64,
}

pub fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.chars().count() <= 120
        && name.chars().next().is_some_and(char::is_alphanumeric)
        && name.chars().all(|c| c.is_alphanumeric() || "._:/-".contains(c))
}

/// 裸の末尾フッタだけが自己申告。引用元を判定できないため観測記録へは決して昇格しない。
pub fn declaration(raw: &str) -> (String, Vec<String>) {
    let trimmed = raw.trim_end();
    match crate::conversation::reply::scan(trimmed).skill(trimmed) {
        Some((body, names)) => (body.replace("\r\n", "\n"), names),
        None => (raw.to_owned(), Vec::new()),
    }
}

pub(crate) fn names(body: &str) -> Option<Vec<String>> {
    let json = body.strip_suffix('\n')?;
    let json = json.strip_suffix('\r').unwrap_or(json);
    if json.contains('\n') || json.len() > 4096 {
        return None;
    }
    let Ok(names) = serde_json::from_str::<Vec<String>>(json) else {
        return None;
    };
    if names.len() > 32 || !names.iter().all(|n| valid_name(n)) {
        return None;
    }
    let mut unique = Vec::new();
    for name in names {
        if !unique.contains(&name) {
            unique.push(name);
        }
    }
    Some(unique)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn older_metadata_without_interval_remains_readable() {
        let usage: SkillUsage =
            serde_json::from_str(r#"{"declared":[],"loaded":[],"supported":false,"runId":"old"}"#).unwrap();
        assert!(usage.interval.is_none());
        assert_eq!(usage.run_id.as_deref(), Some("old"));
    }
    #[test]
    fn declaration_boundaries_and_no_body_pass() {
        let footer = "```skill-usage\n[\"clean-code\",\"reflection\",\"clean-code\"]\n```";
        assert_eq!(declaration(footer), (String::new(), vec!["clean-code".into(), "reflection".into()]));
        assert_eq!(declaration(&format!("[PASS]\n{footer}")).0, "[PASS]");
        for raw in [
            format!("````text\n{footer}\n````"),
            format!("> {footer}"),
            footer.replace("skill-usage\n", "skill-usage \n"),
            footer.replace("clean-code", "<skill-name>"),
            format!("```text\n{footer}"),
        ] {
            assert!(declaration(&raw).1.is_empty(), "{raw}");
        }
        assert_eq!(declaration(&format!("body\r\n{}", footer.replace('\n', "\r\n"))).0, "body");
    }
}
