//! 役割カード（案C 段2）: チャンネルでの役割ごとの短い指示（`src/shared/assets/roles/<name>/ROLE.md`）。
//! 道具のスキル（`assets/skills`、権限「スキル」で配る）とは別物で、スキルの権限がなくても必ずプロンプトに入る。
//! 役割表の行とは「role-<テンプレートID>」の名前で対応する（基本の役割文は役割表から読む）。

use std::sync::LazyLock;

use super::templates::{is_default_expertise, is_default_role_text, is_role_name};
use super::{find_template, role_template, Agent, AgentTemplate, UnmentionedPolicy};
use crate::channel::{Channel, ChannelRole};
use crate::ids::AgentId;
use crate::skill::parse_skill_file;

/// カード名の頭。役割表の ID の前に付ける
const PREFIX: &str = "role-";

/// 本文をプロンプトのどこに入れるか
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CardPlacement {
    /// 仕事の節の直後に足す（相談への答え方・割り振りの節は今までどおり）
    AfterWork,
    /// 仕事の節の直後に入れ、相談への答え方・割り振りの節の代わりにする（専門家）
    ReplacesCollaboration,
}

struct Source {
    name: &'static str,
    markdown: &'static str,
    placement: CardPlacement,
}

const SOURCES: [Source; 4] = [
    Source {
        name: "role-manager",
        markdown: include_str!("../../../../../src/shared/assets/roles/role-manager/ROLE.md"),
        placement: CardPlacement::AfterWork,
    },
    Source {
        name: "role-worker",
        markdown: include_str!("../../../../../src/shared/assets/roles/role-worker/ROLE.md"),
        placement: CardPlacement::AfterWork,
    },
    Source {
        name: "role-expert",
        markdown: include_str!("../../../../../src/shared/assets/roles/role-expert/ROLE.md"),
        placement: CardPlacement::ReplacesCollaboration,
    },
    Source {
        name: "role-ideator",
        markdown: include_str!("../../../../../src/shared/assets/roles/role-ideator/ROLE.md"),
        placement: CardPlacement::AfterWork,
    },
];

/// 読み込んだ役割カード
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoleCard {
    pub name: &'static str,
    pub description: String,
    /// プロンプトに入れる本文（空のこともある）
    pub body: String,
    pub placement: CardPlacement,
}

impl RoleCard {
    /// 人格の節の「基本の役割」行（役割表の行の文。表にない役割なら空）
    pub fn summary(&self) -> String {
        self.template().map(|template| template.defaults.role).unwrap_or_default()
    }

    /// 役割表の行の得意分野（空の役割もある）
    pub fn expertise(&self) -> String {
        self.template().map(|template| template.defaults.expertise).unwrap_or_default()
    }

    /// 役割の表示名（役割表の行の、いまの言語の名前。サイドバーの区分の見出しと同じ）
    pub fn label(&self) -> String {
        self.template().map(|template| template.label).unwrap_or_default()
    }

    fn template(&self) -> Option<AgentTemplate> {
        self.name.strip_prefix(PREFIX).and_then(find_template)
    }
}

static CARDS: LazyLock<Vec<RoleCard>> = LazyLock::new(|| {
    SOURCES
        .iter()
        .map(|source| {
            let file = parse_skill_file(source.markdown, source.name);
            RoleCard { name: source.name, description: file.description, body: file.body, placement: source.placement }
        })
        .collect()
});

/// すべての役割カード（並びは固定）
pub fn role_cards() -> &'static [RoleCard] {
    &CARDS
}

/// 役割の名前からカードを引く。段1 の行に入っている役割表の ID（"manager" など）もカード名に読み替える
pub fn find_role_card(role: &str) -> Option<&'static RoleCard> {
    let role = role.trim();
    let name = if role.starts_with(PREFIX) { role.to_owned() } else { format!("{PREFIX}{role}") };
    CARDS.iter().find(|card| card.name == name)
}

/// 役割表の ID に対応するカード名
pub(super) fn card_name_for_template(template_id: &str) -> String {
    format!("{PREFIX}{template_id}")
}

impl Agent {
    /// 先頭タグから決まる既定の役割カード（行のないチャンネルと、新しい行の初期値）
    pub fn default_role_card(&self) -> Option<&'static RoleCard> {
        role_template(&self.tags).and_then(|template| find_role_card(&template.id))
    }

    /// そのチャンネルでの役割カード。行があれば行の役割（None は役割なし）、なければ本人の既定
    pub fn role_card_in(&self, channel: &Channel) -> Option<&'static RoleCard> {
        match channel.role_of(&self.id) {
            Some(row) => row.role.as_deref().and_then(find_role_card),
            None => self.default_role_card(),
        }
    }

    /// 役割の名前を除いた、分類用の自由なタグ。役割はチャンネルごとに決まるので、保存したタグの役割名は指示文に出さない
    pub fn free_tags(&self) -> Vec<&str> {
        self.tags.iter().map(String::as_str).filter(|tag| !is_role_name(tag)).collect()
    }

    /// 利用者が書いた担当。役割表の書き出しのままなら空（作成時の役割の文で、いまの役割とは限らない）
    pub fn own_role_text(&self) -> &str {
        if is_default_role_text(&self.role) {
            ""
        } else {
            &self.role
        }
    }

    /// 仲間に見せる担当。役割表の書き出しのままなら、そのチャンネルでの役割の文に替える（役割なしは空）
    pub fn role_text_in(&self, channel: &Channel) -> String {
        if is_default_role_text(&self.role) {
            self.role_card_in(channel).map(RoleCard::summary).unwrap_or_default()
        } else {
            self.role.clone()
        }
    }

    /// 指示文に出す得意分野。役割表の書き出しのままなら、いまの役割 card の書き出しに替える（役割なしは空）。
    /// 保存値が空なら空のまま（役割の書き出しで補わない）
    pub fn expertise_as(&self, card: Option<&RoleCard>) -> String {
        if is_default_expertise(&self.expertise) {
            card.map(RoleCard::expertise).unwrap_or_default()
        } else {
            self.expertise.clone()
        }
    }

    /// 新しく作った人の行（全チャンネルに入れる）。役割は先頭タグから決め、スイッチと通知はその役割の既定。
    /// 役割表にない先頭タグは役割なし（名前を呼ばれたときだけ返事する）。本人の保存したスイッチは読まない
    pub fn new_channel_role(&self) -> ChannelRole {
        assigned_channel_role(self.id.clone(), self.default_role_card())
    }
}

/// チャンネルで役割を当てたときの行。スイッチと通知は役割表のその役割の既定にそろえる。
/// None（役割なし）は全部オフの行: 名前を呼ばれたときだけ返事し、相談相手にも割り振りにも出ない
/// （行を消すと「本人の既定」に戻って返事してしまうので、消さずにこの行で表す）
pub fn assigned_channel_role(agent_id: AgentId, card: Option<&RoleCard>) -> ChannelRole {
    let template = card.and_then(RoleCard::template);
    match template {
        Some(template) => ChannelRole {
            agent_id,
            role: Some(card_name_for_template(&template.id)),
            unmentioned: template.defaults.unmentioned,
            consultable: template.defaults.consultable,
            can_delegate: template.defaults.can_delegate,
            notify: super::templates::template_can_notify(&template.id),
        },
        None => ChannelRole {
            agent_id,
            role: None,
            unmentioned: UnmentionedPolicy::Ignore,
            consultable: false,
            can_delegate: false,
            notify: false,
        },
    }
}
