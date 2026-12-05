// 「そのほか」を押したときの下書き: 提案した AI への「@名前 」を用意する（docs/design.md §7.2）。
import { parseMentions, type MentionTarget } from '@/shared/lib/mentions';

/**
 * 下書きに「@名前 」を用意した文。変えなくてよいときは null。
 * - 空（空白だけも）→「@名前 」に置き換える
 * - すでにその相手を呼んでいる → null（「すでに呼んでいるか」は削除されていない全エージェントを候補にして
 *   メンション解析と同じ規則で見る。作者だけで見ると「@ハル2」を「@ハル」と取り違える）
 * - ほかの文 → 消さずに先頭へ「@名前 」を足す
 */
export function draftWithMention(
  current: string,
  author: MentionTarget,
  everyone: readonly MentionTarget[],
  quote?: string,
): string | null {
  const mention = `@${author.name} `;
  if (quote && !current.split('\n').includes(quote)) {
    if (current.trim() === '') return `@${author.name}\n\n${quote}\n\n`;
    const prefix = parseMentions(current, everyone).includes(author.id) ? '' : `@${author.name}\n\n`;
    return `${prefix}${quote}\n\n${current}`;
  }
  if (current.trim() === '') return mention;
  if (parseMentions(current, everyone).includes(author.id)) return null;
  return `${mention}${current}`;
}
