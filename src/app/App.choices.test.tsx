// @vitest-environment jsdom
// 画面の振る舞い（選択肢）: モックの「N択」の返事 → ボタン → 書きかけのある入力欄で「そのほか」→ 先頭に「@名前 」（送らない）。
// アプリ全体をモックのバックエンドで動かす。テストは同じ起動の続きとして順に動く（appFlow.test-support.tsx）。
import { fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { advance, bootApp, closeApp } from './appFlow.test-support';

beforeAll(bootApp);
afterAll(closeApp);

const articles = () => within(screen.getByRole('log')).getAllByRole('article');
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: '#ロビー へのメッセージ' });

/** いちばん新しい発言 */
function lastArticle(): HTMLElement {
  const last = articles().at(-1);
  if (!last) throw new Error('発言がありません');
  return last;
}

it('4択を頼むと、A.〜D. の4つと最後に「そのほか」が押せる形で出る', async () => {
  fireEvent.change(box(), { target: { value: '@ハル 勉強会のテーマを4択で' } });
  fireEvent.click(screen.getByRole('button', { name: '送信' }));
  await advance(15000);

  const group = within(lastArticle()).getByRole('group', { name: /選択肢/ });
  const buttons = within(group).getAllByRole<HTMLButtonElement>('button');
  expect(buttons.map((button) => button.textContent)).toEqual([
    'A. 案その1',
    'B. 案その2',
    'C. 案その3',
    'D. 案その4',
    '✎ そのほか（入力欄で答える）',
  ]);
  expect(buttons.every((button) => !button.disabled)).toBe(true);
  expect(buttons.at(-1)?.hasAttribute('data-choice-other')).toBe(true);
  expect(lastArticle().textContent).not.toContain('```');
});

it('書きかけ（下書きにまだ届いていない値）があっても消さず、先頭に「@ハル 」を足してフォーカスする。送らない', async () => {
  const before = articles().length;
  // IME で確定した直後のように、入力欄の値だけが先に変わっていて下書き（change）にはまだ届いていない状態
  box().value = 'あとで相談';
  fireEvent.click(within(lastArticle()).getByRole('button', { name: /そのほか/ }));
  await advance(300);

  expect(box().value).toBe('@ハル あとで相談');
  expect(document.activeElement).toBe(box());
  expect(articles()).toHaveLength(before);

  // もう一度押しても、すでに呼んでいるので変えない
  fireEvent.click(within(lastArticle()).getByRole('button', { name: /そのほか/ }));
  await advance(300);
  expect(box().value).toBe('@ハル あとで相談');
  expect(articles()).toHaveLength(before);
});
