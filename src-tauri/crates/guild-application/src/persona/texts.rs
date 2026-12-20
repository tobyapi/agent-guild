//! 人格の確認と表情の差分のユースケースの文面（いまの言語）。

use guild_domain::locale;

pub(super) fn not_ready() -> &'static str {
    locale::pick([
        "このバックエンドはいま使える状態ではありません。「設定 → AI 接続」で接続を確かめてください",
        "This backend isn't ready. Check its connection under Settings → AI connections.",
        "该后端当前不可用。请在“设置 → AI 连接”中检查连接。",
        "該後端目前無法使用。請在「設定 → AI 連線」中檢查連線。",
        "이 백엔드는 지금 사용할 수 없습니다. “설정 → AI 연결”에서 연결을 확인하십시오.",
    ])
}

pub(super) fn cannot_draw() -> &'static str {
    locale::pick([
        "このバックエンドでは表情を生成できません。画像を生成できるバックエンドを選んでください",
        "This backend can't generate expressions. Choose a backend that can generate images.",
        "该后端无法生成表情。请选择可以生成图像的后端。",
        "該後端無法產生表情。請選擇可以產生圖像的後端。",
        "이 백엔드로는 표정을 생성할 수 없습니다. 이미지를 생성할 수 있는 백엔드를 선택하십시오.",
    ])
}

pub(super) fn timed_out() -> &'static str {
    locale::pick([
        "時間内に終わらなかったので中断しました。もう一度試してください",
        "It didn't finish in time and was stopped. Please try again.",
        "未能在规定时间内完成，已中断。请重试。",
        "未能在規定時間內完成，已中斷。請重試。",
        "시간 안에 끝나지 않아 중단했습니다. 다시 시도하십시오.",
    ])
}

pub(super) fn cancelled() -> &'static str {
    locale::pick(["取り消しました", "Cancelled", "已取消", "已取消", "취소했습니다"])
}

pub(super) fn empty_voice() -> &'static str {
    locale::pick([
        "返答が空でした。もう一度試してください",
        "The reply was empty. Please try again.",
        "回复为空。请重试。",
        "回覆為空。請重試。",
        "답변이 비어 있습니다. 다시 시도하십시오.",
    ])
}

pub(super) fn audition_intent() -> &'static str {
    locale::pick([
        "声の試し読み（道具は使わない）",
        "Voice audition (no tools)",
        "试读声音（不使用工具）",
        "試讀聲音（不使用工具）",
        "목소리 시험 읽기(도구 사용 안 함)",
    ])
}
