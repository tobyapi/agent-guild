//! 「ください」「の予定」などだけで想起しない。検索時と文書側で同じ語を照合する。
use std::collections::BTreeMap;

pub(super) type Terms = BTreeMap<String, u32>;

fn anchor(chars: &[char]) -> bool {
    chars.iter().all(|c| !c.is_ascii() && c.is_alphabetic() && !matches!(c, 'ぁ'..='ゟ'))
}

fn insert(terms: &mut Terms, chars: &[char]) {
    *terms.entry(chars.iter().collect()).or_default() += 1;
}

pub(super) fn terms(text: &str) -> Terms {
    let mut terms = Terms::new();
    let lower = text.to_lowercase();
    // 英数字は断片で検索せず、区切られた単語の完全一致だけにする。
    let common = ["and", "the", "for", "with", "from", "can", "you", "please", "this", "that", "could", "would"];
    for word in lower.split(|c: char| !c.is_ascii_alphanumeric()) {
        if word.len() >= 3 && word.chars().any(|c| c.is_alphabetic()) && !common.contains(&word) {
            *terms.entry(word.to_owned()).or_default() += 1;
        }
    }
    for word in lower.split(|c: char| c.is_ascii() || !c.is_alphanumeric()) {
        let chars: Vec<_> = word.chars().collect();
        for tri in chars.windows(3).filter(|tri| anchor(tri)) {
            insert(&mut terms, tri);
        }
        // 「週次報告は」と「週次報告の」を区別する。助詞だけを単独の検索語にはしない。
        for four in chars.windows(4).filter(|four| anchor(&four[..3]) || anchor(&four[1..])) {
            insert(&mut terms, four);
        }
    }
    terms
}

pub(super) fn expression(terms: &Terms) -> String {
    terms.keys().map(|word| format!("\"{word}\"")).collect::<Vec<_>>().join(" OR ")
}

// 2字だけのまとまりを追加する。長い語の断片やひらがなは追加しない。
pub(super) fn pairs(text: &str) -> Vec<&str> {
    let mut result = Vec::new();
    for word in text.split(|c: char| !matches!(c, '一'..='鿿' | '々' | 'ァ'..='ヺ' | 'ー')) {
        if word.chars().count() == 2 && !result.contains(&word) {
            result.push(word);
        }
    }
    result
}

// 頻出の3字に助詞などが付いただけの4字も、独立の根拠にしない。
pub(super) fn frequent(term: &str, df: &Terms, cutoff: f64) -> bool {
    let excluded = |s: &str| df.get(s).is_some_and(|&n| f64::from(n) > cutoff);
    if excluded(term) {
        return true;
    }
    if term.is_ascii() || term.chars().count() != 4 {
        return false;
    }
    let mut prefix = term.chars();
    let mut suffix = term.chars();
    prefix.next_back();
    suffix.next();
    excluded(prefix.as_str()) || excluded(suffix.as_str())
}
