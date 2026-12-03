use crate::contract::Code;

// Restrict v1 to unambiguous local drive paths. Parse the wire spelling before
// Path can discard dot segments, a prefix or an alternate data stream.
pub(super) fn absolute(value: &str) -> Result<(String, Vec<String>), Code> {
    let path = value.replace('/', "\\");
    let bytes = path.as_bytes();
    if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || &bytes[1..3] != b":\\" {
        return Err(Code::Denied);
    }
    let parts = relative(&path[3..])?;
    Ok((path[..1].to_ascii_uppercase() + ":\\", parts))
}

pub(super) fn relative(value: &str) -> Result<Vec<String>, Code> {
    let mut parts = Vec::new();
    for part in value.split(['/', '\\']) {
        let stem = part
            .split('.')
            .next()
            .unwrap_or_default()
            .trim_end()
            .to_ascii_lowercase();
        let blocked_device = matches!(
            stem.as_str(),
            "con" | "prn" | "aux" | "nul" | "conin$" | "conout$" | "clock$"
        ) || ["com", "lpt"].iter().any(|prefix| {
            stem.strip_prefix(prefix)
                .is_some_and(|suffix| suffix.len() == 1 && suffix.as_bytes()[0].is_ascii_digit())
        });
        if part.is_empty()
            || part.ends_with(['.', ' '])
            || part.encode_utf16().count() > 255
            || parts.len() >= 128
            || !part.chars().all(supported_char)
            || part.contains([':', '<', '>', '"', '|', '?', '*', '~', '$'])
            || blocked_device
        {
            return Err(Code::Denied);
        }
        parts.push(part.to_owned());
    }
    Ok(parts)
}

// ASCII folds predictably for the deny list. Uncased letters also allow e.g.
// Japanese workspace names without introducing additional case aliases.
fn supported_char(c: char) -> bool {
    c.is_ascii_graphic()
        || c == ' '
        || (!c.is_ascii()
            && c.is_alphabetic()
            && c.to_uppercase().eq([c])
            && c.to_lowercase().eq([c]))
}

pub(super) fn protected(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        ".git"
            | ".github"
            | ".svn"
            | ".hg"
            | ".ssh"
            | ".aws"
            | ".gnupg"
            | ".azure"
            | ".kube"
            | ".docker"
            | ".codex"
            | ".claude"
            | ".agent-isolation"
            | ".git-credentials"
            | ".npmrc"
            | ".netrc"
            | "_netrc"
            | ".env"
            | "guild.db"
    ) || lower.starts_with(".env.")
        || lower.starts_with("guild.db-")
        || lower.starts_with("guild.db.")
        || ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"]
            .iter()
            .any(|s| lower.starts_with(s))
        || [".key", ".pem", ".p12", ".pfx"]
            .iter()
            .any(|s| lower.ends_with(s))
}

pub(super) fn under(path: &[String], root: &[String]) -> bool {
    path.len() >= root.len()
        && path
            .iter()
            .zip(root)
            .all(|(a, b)| a.eq_ignore_ascii_case(b))
}
