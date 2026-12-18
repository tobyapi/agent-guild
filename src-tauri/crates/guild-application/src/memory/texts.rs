//! 記憶の手帳の文面。

use guild_domain::locale;
use guild_domain::memory::{BODY_CHARS, CORE_CHARS};

pub(super) fn topic_too_short() -> String {
    locale::pick([
        "忘れたい話題を2文字以上で入力してください",
        "Enter a topic of at least 2 characters to forget",
        "请输入至少 2 个字符的话题",
        "請輸入至少 2 個字元的話題",
        "잊을 주제를 2자 이상 입력하십시오",
    ])
    .to_owned()
}

pub(super) fn core_full() -> String {
    locale::pick([
        format!("刻印は合計 {CORE_CHARS} 字までです。ほかの刻印を外すか、短くしてください"),
        format!("Pinned memories are limited to {CORE_CHARS} characters in total. Unpin or shorten another one"),
        format!("固定记忆合计最多 {CORE_CHARS} 字。请取消其他固定或缩短内容"),
        format!("固定記憶合計最多 {CORE_CHARS} 字。請取消其他固定或縮短內容"),
        format!("고정 기억은 합계 {CORE_CHARS}자까지입니다. 다른 고정을 해제하거나 줄이십시오"),
    ])
}

pub(super) fn invalid() -> String {
    locale::pick([
        format!("記憶は改行なしの1〜{BODY_CHARS}字で、重要度は1〜5にしてください"),
        format!("A memory must be 1 to {BODY_CHARS} characters on one line, with importance from 1 to 5"),
        format!("记忆须为不换行的 1〜{BODY_CHARS} 字，重要度为 1〜5"),
        format!("記憶須為不換行的 1〜{BODY_CHARS} 字，重要度為 1〜5"),
        format!("기억은 줄바꿈 없이 1〜{BODY_CHARS}자, 중요도는 1〜5로 입력하십시오"),
    ])
}

pub(super) fn not_saved() -> String {
    locale::pick([
        "記憶を保存できませんでした。対象のチャンネルやエージェントがなくなっていないか確かめてください",
        "Could not save the memory. Check that the channel and agent still exist",
        "无法保存记忆。请确认对应的频道和智能体是否仍然存在",
        "無法儲存記憶。請確認對應的頻道和代理是否仍然存在",
        "기억을 저장하지 못했습니다. 해당 채널과 에이전트가 아직 있는지 확인하십시오",
    ])
    .to_owned()
}
