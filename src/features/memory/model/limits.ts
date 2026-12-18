// 記憶の上限（Rust の guild-domain memory/ が正。画面では、送る前の検査と量の目安に使う）

/** 記憶1件の本文の上限（コードポイント。Rust の BODY_CHARS） */
export const BODY_MAX = 300;

export const IMPORTANCE_MIN = 1;
export const IMPORTANCE_MAX = 5;
/** 足すときの重要度の初期値 */
export const DEFAULT_IMPORTANCE = 3;

/** 「この話題の記憶をまとめて忘れる」の語の最短の長さ（Rust の TOPIC_MIN_CHARS） */
export const TOPIC_MIN = 2;

/**
 * 黒板1枚の上限（字）。Rust の BOARD_CHARS と同じ値（手帳を開かずに黒板だけを出すので、ここにも持つ）。
 * 超えた分は、古い行から消える
 */
export const BOARD_LIMIT = 800;

/** 量の目安で「上限が近い」と知らせはじめる割合 */
export const NEAR_RATIO = 0.8;
