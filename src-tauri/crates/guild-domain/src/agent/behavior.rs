//! 振る舞いの設定のまとめ。振り分け・プロンプト・自発活動・実効権限は、エージェントの振る舞いをここ（Agent::behavior）
//! からだけ読む。権限の役割表や設定の置き場所が変わっても、直すのはこの関数の中身だけで済む。

use super::{Agent, Permissions, UnmentionedPolicy};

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
    /// 自発活動をする
    pub autonomy_enabled: bool,
}

impl Agent {
    pub fn behavior(&self) -> Behavior {
        Behavior {
            permissions: self.permissions,
            unmentioned: self.unmentioned,
            consultable: self.consultable,
            can_delegate: self.can_delegate,
            autonomy_enabled: self.autonomy_enabled,
        }
    }
}
