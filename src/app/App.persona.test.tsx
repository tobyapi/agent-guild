// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { advance, bootApp, closeApp, openDialog } from './appFlow.test-support';

beforeAll(bootApp, 30_000);
afterAll(closeApp);

const dialog = () => within(openDialog());
const openTab = (name: string | RegExp) => fireEvent.click(dialog().getByRole('tab', { name }));
const personality = () => dialog().getByRole<HTMLTextAreaElement>('textbox', { name: /^性格/ });
const tone = () => dialog().getByRole<HTMLTextAreaElement>('textbox', { name: /^口調/ });

it('別の人格の例を読み込むと取り消しを引き継がず、保存後も各項目を編集できる', { timeout: 30_000 }, async () => {
  fireEvent.click(screen.getByRole('button', { name: '作業者を作成' }));
  await advance(500);
  openTab('人格');

  fireEvent.change(personality(), { target: { value: '独自の性格設定' } });
  const card = dialog().getByText('慎重・堅実', { selector: 'summary > span' }).closest('details')!;
  fireEvent.click(card.querySelector('summary')!);
  fireEvent.click(within(card).getByRole('button', { name: '置き換える' }));
  const presetText = personality().value;
  expect(dialog().getByRole('button', { name: '元に戻す' })).toBeTruthy();

  openTab(/^基本/);
  fireEvent.change(dialog().getByRole('combobox', { name: /^人格の例/ }), { target: { value: 'web-researcher' } });
  fireEvent.change(dialog().getByLabelText('名前'), { target: { value: 'スイカ' } });
  openTab('人格');
  expect(personality().value).toBe(presetText);
  expect(dialog().queryByRole('button', { name: '元に戻す' })).toBeNull();

  openTab('口調');
  fireEvent.change(tone(), { target: { value: 'ゆっくり確認しながら話す。' } });
  openTab('会話の文体');
  fireEvent.click(dialog().getByRole('radio', { name: '走り書き' }));
  fireEvent.click(dialog().getByRole('checkbox', { name: '用語ほどき' }));
  fireEvent.click(dialog().getByRole('button', { name: '作成' }));
  await advance(1000);

  expect(dialog().getByRole('heading', { name: 'スイカ を編集' })).toBeTruthy();
  openTab('人格');
  expect(personality().value).toBe(presetText);
  openTab('口調');
  expect(tone().value).toBe('ゆっくり確認しながら話す。');
  openTab('会話の文体');
  expect(dialog().getByRole<HTMLInputElement>('radio', { name: '走り書き' }).checked).toBe(true);
  expect(dialog().getByRole<HTMLInputElement>('checkbox', { name: '用語ほどき' }).checked).toBe(true);
});
