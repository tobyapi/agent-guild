// モックの選択肢つきの返答: 人間の発言に「N択」（N は2〜5）とあれば、A.〜の N 個のラベルの a2ui ブロックを付けて返す。
// ブラウザと画面のテストで、選択肢ボタンと「そのほか」を通しで試すためのもの（形は指示文の見本と同じ。docs/design.md §7.2）。
import { HUMAN_ID } from '@/shared/types/domain';
import type { Message } from '@/shared/types/domain';

const PREFIXES = ['A.', 'B.', 'C.', 'D.', 'E.'] as const;
const CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const COUNT = /([2-5２-５])\s*択/;

/** 人間の発言に「N択」（2〜5）があれば N、なければ null */
export function choiceCountOf(trigger: Message | undefined): number | null {
  if (!trigger || trigger.authorId !== HUMAN_ID || trigger.replyToId !== null) return null;
  const digit = COUNT.exec(trigger.content.normalize('NFKC'))?.[1];
  return digit === undefined ? null : Number(digit);
}

/** A.〜の n 個のラベル（例: 「A. 案その1」） */
export const choiceLabels = (n: number): string[] =>
  PREFIXES.slice(0, n).map((prefix, index) => `${prefix} 案その${index + 1}`);

/** 見本と同じ形の a2ui ブロック（閉じた ``` まで） */
export function choiceBlock(labels: readonly string[]): string {
  const surface = {
    version: '1.0',
    createSurface: {
      surfaceId: 's',
      catalogId: CATALOG_ID,
      dataModel: { o: labels.map((t) => ({ t })) },
      components: [
        { id: 'root', component: 'Row', children: { componentId: 'b', path: '/o' } },
        { id: 'b', component: 'Button', child: 't', action: { event: { name: 'pick' } } },
        { id: 't', component: 'Text', text: { '@path': 't' } },
      ],
    },
  };
  return ['```a2ui', JSON.stringify(surface), '```'].join('\n');
}

/** 選択肢つきの返答の本文 */
export function choiceReply(n: number, topic: string): string {
  return [`「${topic}」について、${n}つの案から選んでください。`, '', choiceBlock(choiceLabels(n))].join('\n');
}
