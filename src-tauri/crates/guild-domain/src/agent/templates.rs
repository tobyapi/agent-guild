//! 作成時に使う役割と既定値の表（design.md §2）。
//! テンプレートの ID を書いてよいのはこのファイルだけ（ハーネスが検査）。
//! テンプレートを足すときは、ROWS・契約の実例（contracts/ipc）・ブラウザ用モック（seedTemplates.ts）を一緒に更新する。

use super::permissions::Permissions;
use super::template_model::{AgentTemplate, AgentTemplateDefaults};
use super::template_texts::{self as texts, Texts};
use super::{name_key, UnmentionedPolicy};
use crate::locale;
use crate::skill::expert_collaboration;

/// 表の1行。accent はテンプレート ID と同じ名前、タグは表示名と同じ1つ（サイドバーの区分になる）
struct Row {
    id: &'static str,
    /// 表示名（日本語・英語・簡体字・繁体字・韓国語）。作成時のタグはいまの言語のもの。どの言語のタグでも同じ役割になる
    label: Texts,
    /// 旧版の保存タグを照合するための別名。保存済みの先頭タグをすべて移行するまで残す。
    legacy_tags: &'static [&'static str],
    /// 説明（同じ順）
    description: Texts,
    role: Texts,
    expertise: Texts,
    builtin_skills: &'static [&'static str],
    permissions: Permissions,
    unmentioned: UnmentionedPolicy,
    flags: Flags,
}

impl Row {
    fn role_tags(&self) -> impl Iterator<Item = &'static str> {
        self.label.into_iter().chain(self.legacy_tags.iter().copied())
    }
}

/// 振る舞いのスイッチ
#[derive(Clone, Copy)]
struct Flags {
    consultable: bool,
    can_delegate: bool,
    can_notify: bool,
    autonomy: bool,
}

const QUIET: Flags = Flags { consultable: false, can_delegate: false, can_notify: false, autonomy: false };

/// 作業者は対応する全機能を使う。
const FULL_ACCESS: Permissions = Permissions {
    web_search: true,
    web_fetch: true,
    read_files: true,
    // コマンドは作業場所の外も読めるので、コマンドを許す役割は外の読み取りも許す（role-permissions.md）
    read_anywhere: true,
    write_files: true,
    write_anywhere: true,
    run_commands: true,
    skills: true,
};

/// 作業範囲を限定する役割は、書き込みを作業フォルダの中にとどめる（読み取りは作業者と同じく外も許す）。
/// Web と外部への書き込みは許さない。
const WORKSPACE_TOOLS: Permissions =
    Permissions { web_search: false, web_fetch: false, write_anywhere: false, ..FULL_ACCESS };

/// UI に並べる順。調査や利用者目線は担当・得意分野で表す。
const ROWS: [Row; 4] = [
    Row {
        id: "worker",
        builtin_skills: &[],
        label: ["作業者", "Worker", "执行者", "執行者", "작업자"],
        legacy_tags: &[],
        description: [
            "必要なことを調べ、作り、試して、仕事を完成させます。メンションがなくても答えます。",
            "Researches, builds, and tests whatever is needed to finish the job. Answers even without a mention.",
            "调查、制作并测试所需的内容，完成工作。即使没有提及也会回答。",
            "調查、製作並測試所需的內容，完成工作。即使沒有提及也會回答。",
            "필요한 것을 조사하고 만들고 시험하여 일을 완성합니다. 멘션이 없어도 답합니다.",
        ],
        role: texts::WORKER_ROLE,
        expertise: texts::EMPTY,
        permissions: FULL_ACCESS,
        unmentioned: UnmentionedPolicy::Answer,
        flags: QUIET,
    },
    Row {
        id: "ideator",
        builtin_skills: &["concept-shift", "introspection"],
        label: ["発案者", "Ideator", "创意者", "發想者", "아이디어담당"],
        legacy_tags: &["発想役"],
        description: [
            "複数のアイデアや別の切り口を提案します。呼ばれたときに案をまとめて返します。",
            "Proposes multiple ideas and alternative angles. When called on, returns the options in summary.",
            "提出多个创意和不同的切入点。被叫到时整理好方案后回复。",
            "提出多個點子和不同的切入點。被呼叫時整理好方案後回覆。",
            "여러 아이디어와 다른 관점을 제안합니다. 호출되면 안을 정리해서 답합니다.",
        ],
        role: texts::IDEATOR_ROLE,
        expertise: texts::EMPTY,
        permissions: Permissions { web_search: true, web_fetch: true, ..WORKSPACE_TOOLS },
        unmentioned: UnmentionedPolicy::Ignore,
        flags: Flags { consultable: true, ..QUIET },
    },
    Row {
        id: "expert",
        builtin_skills: &[expert_collaboration::NAME, "universal-critique"],
        label: ["専門家", "Expert", "专家", "專家", "전문가"],
        legacy_tags: &[],
        description: [
            "専門知識や指定された目線で案・成果物を評価し、根拠と改善案を返します。",
            "Evaluates proposals and deliverables with expert knowledge or a given perspective, returning reasons and improvements.",
            "以专业知识或指定的视角评估方案和成果，并给出依据和改进建议。",
            "以專業知識或指定的觀點評估方案和成果，並提出依據和改善建議。",
            "전문 지식이나 지정된 관점으로 안과 결과물을 평가하고, 근거와 개선안을 제시합니다.",
        ],
        role: texts::EXPERT_ROLE,
        expertise: texts::EMPTY,
        permissions: Permissions { read_anywhere: true, ..WORKSPACE_TOOLS },
        unmentioned: UnmentionedPolicy::Fallback,
        flags: Flags { consultable: true, ..QUIET },
    },
    Row {
        id: "manager",
        builtin_skills: &["universal-manager", "reflection", "eli5"],
        label: ["マネージャー", "Manager", "经理", "經理", "매니저"],
        legacy_tags: &[],
        description: [
            "分担が必要かを判断し、方針と担当を決めます。結果を確かめ、まとめて報告します。",
            "Decides whether work needs to be split, then sets the direction and responsibilities. Checks the results and reports a summary.",
            "判断是否需要分工，并确定方针和职责。核实结果后汇总报告。",
            "判斷是否需要分工，並決定方針和職責。確認結果後彙整報告。",
            "분담이 필요한지 판단하고 방침과 담당을 정합니다. 결과를 확인하고 정리해서 보고합니다.",
        ],
        role: texts::MANAGER_ROLE,
        expertise: texts::MANAGER_EXPERTISE,
        permissions: Permissions { read_anywhere: true, ..WORKSPACE_TOOLS },
        unmentioned: UnmentionedPolicy::Lead,
        flags: Flags { can_delegate: true, can_notify: true, ..QUIET },
    },
];

/// すべてのテンプレート（UI に並べる順）
pub fn templates() -> Vec<AgentTemplate> {
    ROWS.iter()
        .map(|row| AgentTemplate {
            id: row.id.to_owned(),
            label: locale::pick(row.label).to_owned(),
            description: locale::pick(row.description).to_owned(),
            accent: Some(row.id.to_owned()),
            builtin_skills: row.builtin_skills.iter().map(|name| (*name).to_owned()).collect(),
            role_tags: row.role_tags().map(str::to_owned).collect(),
            role_texts: row.role.iter().map(|text| (*text).to_owned()).collect(),
            defaults: AgentTemplateDefaults {
                tags: vec![locale::pick(row.label).to_owned()],
                role: locale::pick(row.role).to_owned(),
                expertise: locale::pick(row.expertise).to_owned(),
                permissions: row.permissions,
                unmentioned: row.unmentioned,
                consultable: row.flags.consultable,
                can_delegate: row.flags.can_delegate,
                autonomy_enabled: row.flags.autonomy,
            },
        })
        .collect()
}

/// ID でテンプレートを引く（初期データの組み立てなどに使う）
pub fn find_template(id: &str) -> Option<AgentTemplate> {
    templates().into_iter().find(|template| template.id == id)
}

/// 先頭タグに対応する役割。権限とプロンプトの基本の仕事で共通に使う。
/// どの言語の表示名のタグでも同じ役割になる（作成したときの言語のタグが保存されている）
pub fn role_template(tags: &[String]) -> Option<AgentTemplate> {
    find_template(row_for_tags(tags)?.id)
}

fn row_for_tags(tags: &[String]) -> Option<&'static Row> {
    let head = name_key(tags.first()?.trim());
    ROWS.iter().find(|row| row.role_tags().any(|tag| name_key(tag) == head))
}

/// 役割の名前か（全言語の表示名と旧版の別名。照合は先頭タグと同じ）
pub(super) fn is_role_name(tag: &str) -> bool {
    let key = name_key(tag.trim());
    ROWS.iter().any(|row| row.role_tags().any(|name| name_key(name) == key))
}

/// 担当が役割表の書き出しのままか（どの役割・どの言語でも。利用者が書いた文ではない）
pub(super) fn is_default_role_text(text: &str) -> bool {
    ROWS.iter().any(|row| row.role.contains(&text.trim()))
}

/// 得意分野が役割表の書き出しのままか（どの役割・どの言語でも）。書き出しが空の役割が多いので、空は書き出しとみなさない
pub(super) fn is_default_expertise(text: &str) -> bool {
    let text = text.trim();
    !text.is_empty() && ROWS.iter().any(|row| row.expertise.contains(&text))
}

/// アプリが実行する通知の権限。会話の割り振り設定やランナーの道具の権限とは独立。
pub(super) fn notification_allowed(tags: &[String]) -> bool {
    row_for_tags(tags).is_some_and(|row| row.flags.can_notify)
}

/// 役割表の ID の行が通知できるか（役割カードを当てるときの通知の既定）
pub(super) fn template_can_notify(id: &str) -> bool {
    ROWS.iter().find(|row| row.id == id).is_some_and(|row| row.flags.can_notify)
}
