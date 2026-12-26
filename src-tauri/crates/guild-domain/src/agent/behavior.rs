//! 振る舞いの設定のまとめ。振り分け・プロンプト・自発活動・実効権限は、エージェントの振る舞いをここ
//! （Agent::behavior / Agent::behavior_in）からだけ読む。設定の置き場所が変わっても、直すのはこの中身だけで済む。

use super::{Agent, Permissions, UnmentionedPolicy};
use crate::channel::{Channel, ChannelRole};

/// エージェントの振る舞いを決める設定
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Behavior {
    /// 保存した権限（どのバックエンドでも同じ。そのバックエンドで実際に使える操作は effective_permissions）
    pub permissions: Permissions,
    /// メンションのない人間の発言への反応
    pub unmentioned: UnmentionedPolicy,
    /// 「相談のしかた」の相談相手の一覧に載る。全員がどのチャンネルのメンバーでもあるので、
    /// オフでもエージェントにメンションされれば答える（呼び出しは止まらない）
    pub consultable: bool,
    /// tasks ブロックでタスクを割り振れる（マネージャー）
    pub can_delegate: bool,
    /// notify ブロックでデスクトップ通知を出せる
    pub notify: bool,
    /// 自発活動をする
    pub autonomy_enabled: bool,
}

impl Agent {
    /// 本人の保存した振る舞い。権限と自発活動は常にここ。役割のスイッチ（unmentioned・consultable・can_delegate・notify）は
    /// 版14 の移行で写す元の値で、チャンネルの中のふるまいには使わない（behavior_in で読む）
    pub fn behavior(&self) -> Behavior {
        Behavior {
            permissions: self.permissions,
            unmentioned: self.unmentioned,
            consultable: self.consultable,
            can_delegate: self.can_delegate,
            notify: super::role_can_notify(&self.tags),
            autonomy_enabled: self.autonomy_enabled,
        }
    }

    /// そのチャンネルでの振る舞い。役割のスイッチは、そのチャンネルでの役割（role_card_in）の既定で決まる。
    /// 役割なしは全部オフ（名前を呼ばれたときだけ返事する）。行に保存したスイッチは読まない（版13 に戻すときのために残すだけ）
    pub fn behavior_in(&self, channel: &Channel) -> Behavior {
        let role = super::assigned_channel_role(self.id.clone(), self.role_card_in(channel));
        Behavior {
            unmentioned: role.unmentioned,
            consultable: role.consultable,
            can_delegate: role.can_delegate,
            notify: role.notify,
            ..self.behavior()
        }
    }

    /// 本人の既定から作る、そのチャンネルでの役割の行（新しいチャンネル・新しいエージェント・移行で使う）
    pub fn default_channel_role(&self) -> ChannelRole {
        let behavior = self.behavior();
        ChannelRole {
            agent_id: self.id.clone(),
            role: super::role_template(&self.tags)
                .map(|template| super::role_card::card_name_for_template(&template.id)),
            unmentioned: behavior.unmentioned,
            consultable: behavior.consultable,
            can_delegate: behavior.can_delegate,
            notify: behavior.notify,
        }
    }
}
