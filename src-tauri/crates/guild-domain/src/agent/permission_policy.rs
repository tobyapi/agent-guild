//! 作成時の初期権限と、保存した権限からバックエンドで使える操作を求める規則。

use super::{role_template, Permissions};
use crate::backend::BackendInfo;

/// 役割が未設定のときは、参照とスキルだけ（作業者の広い権限にはしない）。
pub fn role_permissions(tags: &[String]) -> Permissions {
    role_template(tags).map(|template| template.defaults.permissions).unwrap_or(Permissions {
        read_files: true,
        read_anywhere: false,
        skills: true,
        ..Permissions::default()
    })
}

/// OS通知の要求は、先頭タグに対応する役割表だけで許可する。
pub fn role_can_notify(tags: &[String]) -> bool {
    super::templates::notification_allowed(tags)
}

/// 保存した権限のうち、そのバックエンドが実際に使える操作。道具がない操作と、隔離できないなどの理由で
/// ほかの許可を前提にする操作（permissionRules）を除く。連鎖する依存も収束するまで解決する。結果は必ず permissions の部分集合
pub(super) fn usable_permissions(permissions: Permissions, backend: Option<&BackendInfo>, legacy: bool) -> Permissions {
    let Some(backend) = backend else { return permissions };
    let mut effective = permissions.intersect(backend.capabilities);
    let strict = if legacy { &[][..] } else { &backend.strict_permission_rules[..] };
    loop {
        let previous = effective;
        for rule in backend.permission_rules.iter().chain(strict) {
            if !rule.missing(&effective).is_empty() {
                effective.deny(rule.when);
            }
        }
        if previous == effective {
            return effective;
        }
    }
}
