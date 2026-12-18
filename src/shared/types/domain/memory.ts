// 記憶の手帳（Rust の guild-domain memory/card.rs）。保存と想起はアプリ（Rust）が仲介する。

/** 記憶の層: 刻印（常に渡す）・エピソード（関係するものだけ渡す）・黒板（チャンネルの全員に渡す） */
export type MemoryKind = 'core' | 'episode' | 'board';

/** 忘れる速さ: 一時メモ（数日で薄れ、使わなければ消える）・ふつうのメモ・教訓（ゆっくり薄れる） */
export type MemoryClass = 'scratch' | 'note' | 'lesson';

export interface MemoryCard {
  id: number;
  /** 持ち主。黒板に人間が書いたものは null */
  agentId: string | null;
  /** null は全チャンネル共通 */
  channelId: string | null;
  kind: MemoryKind;
  class: MemoryClass;
  /** 1〜5 */
  importance: number;
  /** 1〜300文字（改行なし） */
  body: string;
  /** プロンプトに入るときの字数（ID と区切りを含む） */
  chars: number;
  createdAt: number;
  recallCount: number;
  lastRecalledAt: number | null;
  /** 氷室に沈んだ時刻（null は現役） */
  archivedAt: number | null;
}

/** 手帳から足す記憶。黒板（kind が board）は channelId が必須で、agentId は使わない */
export interface MemoryCardInput {
  agentId: string | null;
  channelId: string | null;
  kind: MemoryKind;
  class: MemoryClass;
  importance: number;
  body: string;
}

/** 記憶の範囲の変更先 */
export type MemoryCardScope = { type: 'global' } | { type: 'channel'; channelId: string };

/** 手帳からの変更。null の項目は変えない */
export interface MemoryCardPatch {
  body: string | null;
  /** 刻印への昇格（core）・解除（episode） */
  kind: MemoryKind | null;
  class: MemoryClass | null;
  importance: number | null;
  scope: MemoryCardScope | null;
  /** true で氷室へ送り、false で戻す */
  archived: boolean | null;
}

/** エージェント1人の記憶（黒板は含めない。氷室は含める）と、プロンプトに入る量の目安 */
export interface MemoryLedger {
  cards: MemoryCard[];
  coreLimit: number;
  episodeLimit: number;
  boardLimit: number;
  /** MEMORY.md の字数（プロンプトに入るのは末尾 memoryFileLimit 字まで） */
  memoryFileChars: number;
  memoryFileLimit: number;
}

/** memory-changed のペイロード（agentId はその持ち主、channelId は黒板が変わったチャンネル。どちらも null は全体の整理） */
export interface MemoryChanged {
  agentId: string | null;
  channelId: string | null;
}
