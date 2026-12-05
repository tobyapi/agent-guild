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
  const request = trigger.content.replace(/^\s*>.*$/gmu, '');
  const digit = COUNT.exec(request.normalize('NFKC'))?.[1];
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
export function choiceReply(n: number, topic: string, detailed = false): string {
  const question = `「${topic}」について、${n}つの案から選んでください。`;
  const paragraphs = detailed
    ? [
        '次回の配布方法を、受け取る人と運営側の作業に分けて考えました。初回は準備にかけられる時間が短く、連絡先や利用環境も参加者ごとに違うので、手順の分かりやすさを優先します。',
        '## 配布方法の比較\n- **参加者に先行配布**すると、短い期間で操作の感想を集められます。案内を送る相手は少なく済みますが、あとから一般公開するときは案内をもう一度書き直す必要があります。\n- **全員に同時配布**すると、一度の案内で対象者に届きます。問い合わせが同じ日に集中するので、操作の手順やよくある質問を事前に用意しておく必要があります。',
        '## 公開前の準備\n- 申込フォームと案内ページの説明をそろえます。\n- 当日の問い合わせを確認する担当を決めます。',
        `**${question}**`,
      ]
    : [question];
  return [...paragraphs, choiceBlock(choiceLabels(n))].join('\n\n');
}
