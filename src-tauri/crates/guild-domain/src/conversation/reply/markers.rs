//! 引用とコード例を避け、本文に混ざった相槌の予約形だけを除く。
use super::blocks::blocks;

pub(super) fn only_controls(text: &str) -> bool {
    let mut from = 0;
    for b in blocks(text) {
        if !text[from..b.start].trim().is_empty()
            || !matches!(b.open, "```tasks" | "```notify" | "```skill-usage" | "```memory-ops")
        {
            return false;
        }
        from = b.end;
    }
    text[from..].trim().is_empty()
}

pub(super) fn clean(text: &str) -> Option<String> {
    if !text.contains(['P', 'p']) {
        return None;
    }
    let mut out = String::new();
    let mut from = 0;
    for b in blocks(text) {
        prose(&text[from..b.start], &mut out);
        out.push_str(&text[b.start..b.end]);
        from = b.end;
    }
    prose(&text[from..], &mut out);
    (out.len() != text.len()).then_some(out)
}

fn prose(text: &str, out: &mut String) {
    let mut rest = text;
    'lines: while !rest.is_empty() {
        let end = rest.find('\n').map_or(rest.len(), |i| i + 1);
        let line = &rest[..end];
        for at in candidates(line) {
            if let Some((start, stop)) = reserved(rest, at) {
                out.push_str(&rest[..start]);
                rest = &rest[stop..];
                continue 'lines;
            }
        }
        out.push_str(line);
        rest = &rest[end..];
    }
}

pub(super) fn has_pass(text: &str) -> bool {
    let mut from = 0;
    for block in blocks(text) {
        if prose_has_pass(&text[from..block.start]) {
            return true;
        }
        from = block.end;
    }
    prose_has_pass(&text[from..])
}

fn prose_has_pass(text: &str) -> bool {
    text.lines().any(|line| {
        candidates(line).any(|at| {
            line.get(at.saturating_sub(1)..).is_some_and(|s| s.starts_with(super::PASS_TOKEN))
                || reserved(line, at).is_some()
        })
    })
}

/// 引用行とインラインコードを飛ばし、地の文で P/p が現れる位置だけを返す。
fn candidates(line: &str) -> impl Iterator<Item = usize> + '_ {
    let mut at = if line.trim_start().starts_with('>') { line.len() } else { 0 };
    std::iter::from_fn(move || {
        while let Some(pos) = line[at..].find(['`', 'P', 'p']) {
            at += pos;
            if line[at..].starts_with('`') {
                at += inline_width(&line[at..]);
            } else {
                at += 1;
                return Some(at - 1);
            }
        }
        None
    })
}

fn inline_width(code: &str) -> usize {
    let width = code.len() - code.trim_start_matches('`').len();
    let mut after = &code[width..];
    while let Some(end) = after.find('`') {
        let closing = &after[end..];
        after = closing.trim_start_matches('`');
        if closing.len() - after.len() == width {
            return code.len() - after.len();
        }
    }
    width
}

fn reserved(text: &str, at: usize) -> Option<(usize, usize)> {
    let pass = text.get(at..at + 4)?;
    if !pass.eq_ignore_ascii_case("pass") {
        return None;
    }
    let before = text[..at].trim_end();
    let bracket = before.strip_suffix(['[', '［']);
    let line = text[at + 4..].split('\n').next()?.trim_start();
    let colon = line.strip_prefix([':', '：']);
    let tail = colon.unwrap_or(line).trim_start();
    if !tail.get(..5)?.eq_ignore_ascii_case("react") {
        return None;
    }
    let after = &tail[5..];
    let equals = after.trim_start().starts_with(['=', '＝']);
    if !((bracket.is_some() && (after.is_empty() || after.starts_with([']', '］']) || equals))
        || (colon.is_some() && equals))
    {
        return None;
    }
    let start = bracket.map_or(at, str::len);
    let value = &text[at..];
    let first = value.find([']', '］', '\n', '\r']).unwrap_or(value.len());
    // note 中の改行や余分な括弧で無効になった記号からも、注記を本文に漏らさない。
    const NOTE: &str = " note=\"";
    if let Some(open) = value[..first].find(NOTE) {
        let quoted = &value[open + NOTE.len()..];
        if let Some((_, rest)) = quoted.split_once("\"]") {
            return Some((start, text.len() - rest.len()));
        }
    }
    let end = value[first..].strip_prefix([']', '］']).map_or(first, |s| value.len() - s.len());
    Some((start, at + end))
}
