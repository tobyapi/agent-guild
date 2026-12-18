// リアクション（発言の足元の相槌）に使える絵文字。正は Rust（guild-domain の conversation/reply.rs の REACTIONS）。
// 実例は contracts/behavior/reactions.json。

/** 使える絵文字のすべて（エージェントの [PASS:react=…] と人間のリアクションで共通） */
export const REACTION_EMOJIS: readonly string[] = [
  '👍',
  '👀',
  '✨',
  '✅',
  '🙏',
  '👏',
  '🎉',
  '❤️',
  '😊',
  '🙂',
  '🤔',
  '🙌',
  '💡',
  '👍🏻',
  '👍🏼',
  '👍🏽',
  '👍🏾',
  '👍🏿',
];

const SKIN_TONE = /[\u{1F3FB}-\u{1F3FF}]/u;

/** 人間が1クリックで選ぶ候補（肌の色の違いは出さない） */
export const REACTION_CHOICES: readonly string[] = REACTION_EMOJIS.filter((emoji) => !SKIN_TONE.test(emoji));

export function isReactionEmoji(emoji: string): boolean {
  return REACTION_EMOJIS.includes(emoji);
}
