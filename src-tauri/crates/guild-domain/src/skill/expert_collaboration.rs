//! レビュアーの基本指示。エディターに表示する内蔵スキルと同じ本文を使う。

use std::sync::LazyLock;

use super::{parse_skill_file, Skill};

pub const NAME: &str = "expert-collaboration";
/// この役割の名前と、1.0.34 までの名前。本文は名前だけを替えたので、前の版で取り込んだ手つかずのコピーも見分けられる
const LABEL: &str = "レビュアー";
const OLD_LABEL: &str = "専門家";
const SKILL_MD: &str = include_str!("../../../../../src/shared/assets/skills/expert-collaboration/SKILL.md");

pub fn body() -> &'static str {
    static BODY: LazyLock<String> = LazyLock::new(|| parse_skill_file(SKILL_MD, NAME).body);
    &BODY
}

/// 役割の指示として配る内蔵参照と、改名を含む同本文のコピー（役割の名前だけが古いものも）。同名でも独自の本文なら通常のスキルとして残す。
pub fn is_role_instruction(skill: &Skill) -> bool {
    skill.builtin_name() == Some(NAME) || skill.body.trim().replace(OLD_LABEL, LABEL) == body().trim()
}
