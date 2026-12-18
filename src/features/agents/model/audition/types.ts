// 台本プレビュー（docs/design.md「台本プレビュー」）の台詞の部品の形。台詞そのものは lines/ に言語ごとに置く。
import type { AuditionScene } from '@/shared/types/domain';

/** 思考コンパスの軸の傾き（mid は指定なし） */
export type Lean = 'low' | 'mid' | 'high';

/**
 * 1つの場面の台詞の部品。{intro}（自己紹介）・{me}・{Me}（文頭の一人称）・{meSubject}・{meTopic}（韓国語の助詞つき）・
 * {peer}（仲間の呼び方）を埋める
 */
export interface SceneLines {
  /** 書き出し。伝え方の軸で選ぶ（low = 結論ファースト、high = 共感・背景重視） */
  lead: Readonly<Record<Lean, string>>;
  /** 判断の軸の一文（low = 慎重・検証、high = 大胆・試行）。指定なしなら入れない */
  judgment: Readonly<Record<Exclude<Lean, 'mid'>, string>>;
  /** 発想の軸の一文（low = 収束・批評、high = 発散・アイデア）。指定なしなら入れない */
  ideas: Readonly<Record<Exclude<Lean, 'mid'>, string>>;
  /** 個性が濃いめの場面で、締めの前に足す一言 */
  flourish: string;
  /** 締め。伝え方の軸で選ぶ。口癖・語尾はここに付く */
  close: Readonly<Record<Lean, string>>;
}

export interface AuditionLanguage {
  scenes: Readonly<Record<AuditionScene, SceneLines>>;
  /** 一人称が指定なしのときの一人称 */
  me: string;
  /** 仲間の呼び方を見せるための、見本の仲間の名前 */
  peer: string;
  /** 仲間の呼び方が指定なしのときの呼び方（{peer} に見本の名前が入る） */
  peerDefault: string;
  /** 自己紹介（{name}・{me} など）。名前がなければ introUnnamed */
  intro: string;
  introUnnamed: string;
  /** 一人称を指定したときの自己紹介（英語のように、一人称で動詞の形が変わる言語だけ） */
  introOwn?: string;
  introUnnamedOwn?: string;
  /** 文と文のあいだ（日本語・中国語は空、英語・韓国語は空白） */
  space: string;
  /** 文末の句点（口癖を1文として足すときに補う） */
  stop: string;
  /** 個性が出る場面の締めで、句点の代わりに使う感嘆符 */
  exclaim: string;
  /** 語尾を文につなぐ文字（英語は ", "） */
  endingJoin: string;
  /** 人間への呼びかけを、最初の文に付ける */
  vocative: (you: string, text: string) => string;
  /** 一人称の主語・主題の形（韓国語は助詞が変わる。ほかの言語は一人称そのまま） */
  subject?: (me: string) => string;
  topic?: (me: string) => string;
}
