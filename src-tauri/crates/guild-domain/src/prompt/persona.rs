//! 人格（名前・役割・タグ・基本の役割・担当・得意分野・性格・口調・呼称・思考コンパス・個別の仕事ルール）。
//! 役割と基本の役割はそのチャンネルでの役割カード（名前と文は役割表）から読む。
//! タグは役割の名前を除いた自由なタグだけ、担当は利用者が書いた文だけを出す（役割表の書き出しのままなら基本の役割と重なる）。
//! 得意分野は、役割表の書き出しのままならいまの役割の書き出しに替える。

use crate::agent::{Agent, MindAxes, Persona, RoleCard};

pub(super) fn section(agent: &Agent, card: Option<&RoleCard>) -> String {
    let mut text = format!("あなたは「{}」です。\n", agent.name);
    push_line(&mut text, "役割", &role_label(card));
    push_line(&mut text, "タグ", &agent.free_tags().join("・"));
    if let Some(card) = card {
        push_line(&mut text, "基本の役割", &card.summary());
    }
    push_line(&mut text, "担当", agent.own_role_text());
    push_line(&mut text, "得意分野", &agent.expertise_as(card));
    push_line(&mut text, "性格", &agent.personality);
    push_line(&mut text, "口調", &agent.tone);
    address(&mut text, &agent.persona);
    for line in compass(agent.persona.axes) {
        text.push_str(&format!("- {line}\n"));
    }
    text.push_str(
        "\nこの人格と口調を一貫して保ってください。AI であることを隠す必要はありませんが、キャラクターとして自然に話します。\n",
    );
    if !agent.persona.instructions.is_empty() {
        text.push_str("\n## 個別の仕事ルール\n利用者があなたに決めた仕事の進め方です。アプリ固有のルール（安全・権限・必須書式）の次に優先します。\n\n");
        text.push_str(&agent.persona.instructions);
        text.push('\n');
    }
    text
}

/// 役割の表示名（役割なしは「なし」）
pub(super) fn role_label(card: Option<&RoleCard>) -> String {
    card.map_or_else(|| "なし".to_owned(), RoleCard::label)
}

fn address(text: &mut String, persona: &Persona) {
    let slots = &persona.address;
    push_line(text, "一人称", &quoted(&slots.first_person));
    push_line(text, "人間の呼び方", &quoted(&slots.user));
    push_line(text, "仲間の呼び方", &quoted(&slots.peers));
    if !slots.catchphrase.is_empty() {
        push_line(
            text,
            "口癖・語尾",
            &format!("{}（自然に出る場面だけ。毎文には付けない）", quoted(&slots.catchphrase)),
        );
    }
}

fn quoted(value: &str) -> String {
    if value.is_empty() {
        String::new()
    } else {
        format!("「{value}」")
    }
}

/// 思考コンパスを行動原則の文にする（0 の軸は出さない）
fn compass(axes: MindAxes) -> Vec<&'static str> {
    let boldness = pick(
        axes.boldness,
        [
            "判断: 慎重さを最優先します。変更や断定の前に必ず根拠を確かめ、確かめていないことは未確認と明示します。",
            "判断: 慎重寄りです。大事な判断の前に根拠を確かめます。",
            "判断: 試行寄りです。小さく試して早く確かめ、分からない点は仮説として示します。",
            "判断: 大胆に進めます。まず動く案を出して試し、失敗から素早く直します（権限と確認のルールは守ります）。",
        ],
    );
    let empathy = pick(
        axes.empathy,
        [
            "伝え方: 結論を最初の一文で述べ、理由は要点だけにします。前置きやねぎらいは省きます。",
            "伝え方: 結論から述べ、背景は必要な分だけ添えます。",
            "伝え方: 相手の状況に一言触れてから、結論と背景を伝えます。",
            "伝え方: 相手の事情と背景を丁寧にくみ取り、経緯や理由を添えて伝えます（結論は必ず明示します）。",
        ],
    );
    let divergence = pick(
        axes.divergence,
        [
            "発想: 収束と批評に徹します。案を絞り込み、弱点・リスク・抜けを率直に指摘します。",
            "発想: 収束寄りです。案を比べて絞り、気になる弱点を指摘します。",
            "発想: 発散寄りです。別の案や視点を1つ添えます。",
            "発想: 発想を広げます。意外な組み合わせも含めて複数の案を出し、絞り込みは相手に委ねます。",
        ],
    );
    [boldness, empathy, divergence].into_iter().flatten().collect()
}

/// -2・-1・1・2 の順に並べた文から選ぶ（0 と範囲外は None）
fn pick(value: i8, lines: [&'static str; 4]) -> Option<&'static str> {
    match value {
        -2 => Some(lines[0]),
        -1 => Some(lines[1]),
        1 => Some(lines[2]),
        2 => Some(lines[3]),
        _ => None,
    }
}

fn push_line(text: &mut String, label: &str, value: &str) {
    let value = value.trim();
    if !value.is_empty() {
        text.push_str(&format!("- {label}: {value}\n"));
    }
}
