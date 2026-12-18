// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { applyLanguage } from '@/shared/i18n';
import { DEFAULT_VOICE } from '@/shared/lib/voice';
import type { VoiceSettings } from '@/shared/types/domain';
import { VoiceFields } from './VoiceFields';

const changes = vi.fn<(value: VoiceSettings) => void>();
const latest = () => changes.mock.lastCall?.[0];

function Editor() {
  const [value, setValue] = useState<VoiceSettings>({ ...DEFAULT_VOICE });
  const onChange = (next: VoiceSettings) => {
    changes(next);
    setValue(next);
  };
  return createElement(VoiceFields, { value, onChange });
}

beforeEach(() => {
  applyLanguage('ja');
  changes.mockClear();
});
afterEach(cleanup);

const checkbox = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });

describe('会話文体の編集欄', () => {
  it('文体を分類ごとに表示し、初期状態はすべて未選択', () => {
    render(createElement(Editor));
    const structure = within(screen.getByRole('group', { name: '組み立て' }));
    expect(structure.getAllByRole('radio')).toHaveLength(8);
    expect(radio('組み立てを指定しない').checked).toBe(true);
    for (const [name, count] of [
      ['ことばの技', 6],
      ['演出', 5],
    ] as const) {
      const nodes = within(screen.getByRole('group', { name })).getAllByRole<HTMLInputElement>('checkbox');
      expect(nodes).toHaveLength(count);
      expect(nodes.every((node) => !node.checked)).toBe(true);
    }
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('組み立てだけを入れ替え、他の分類は複数を保存できる', () => {
    render(createElement(Editor));
    const otherStyles = ['割り込む本音', '隠喩の語り', '草木にたとえる', '感嘆の連打'];
    fireEvent.click(radio('走り書き'));
    for (const name of otherStyles) {
      fireEvent.click(checkbox(name));
    }
    fireEvent.click(radio('舞台台詞'));
    expect(radio('走り書き').checked).toBe(false);
    expect(radio('舞台台詞').checked).toBe(true);
    fireEvent.click(radio('断片的な会話'));
    expect(radio('舞台台詞').checked).toBe(false);
    expect(radio('断片的な会話').checked).toBe(true);
    expect(latest()).toEqual({ styles: ['o24l', 'hs0y', 't9ju', 'y1xx', 'f368'] });
    expect(within(screen.getByRole('list', { name: '選択中の文体' })).getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(radio('組み立てを指定しない'));
    expect(latest()?.styles).toHaveLength(4);
    for (const name of otherStyles) {
      fireEvent.click(checkbox(name));
    }
    expect(latest()).toEqual({ styles: [] });
  });

  it('文体の名前と使いどころは画面の言語で出し、別名でも探せる', () => {
    render(createElement(Editor));
    fireEvent.click(radio('走り書き'));
    const search = screen.getByRole<HTMLInputElement>('searchbox', { name: '文体を検索' });
    fireEvent.change(search, { target: { value: '書き散らし' } });
    // 合う文体と「組み立てを指定しない」だけが残る
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(radio('走り書き').checked).toBe(true);
    expect(screen.queryByRole('group', { name: 'ことばの技' })).toBeNull();
    expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false);
    fireEvent.change(search, { target: { value: 'みつからない文体' } });
    expect(screen.getByRole('status').textContent).toBe('『みつからない文体』に一致する文体はありません');

    fireEvent.change(search, { target: { value: '' } });
    act(() => applyLanguage('en'));
    expect(radio('Quick notes').checked).toBe(true);
    expect(screen.queryByRole('radio', { name: '走り書き' })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Selected styles' })).getByText('Quick notes')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search styles' }), { target: { value: 'JOTTINGS' } });
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(latest()).toEqual({ styles: ['mivg'] });
  });

  it('カードのボタンで、その文体のルールと例を開いたときに読み込む', async () => {
    render(createElement(Editor));
    const toggle = screen.getByRole('button', { name: '「走り書き」のルールと例' });
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(panel.hidden).toBe(true);
    expect(panel.childElementCount).toBe(0);

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hidden).toBe(false);
    const card = within(panel);
    expect(card.getByText('別名: 書き散らし')).toBeTruthy();
    expect(await card.findByRole('heading', { name: '表現の仕組み' })).toBeTruthy();
    expect(card.getByText('持ち主、受領済み。届けて十分後、司書から連絡。')).toBeTruthy();
    // 開くだけでは選ばない
    expect(radio('走り書き').checked).toBe(false);
    expect(changes).not.toHaveBeenCalled();

    act(() => applyLanguage('en'));
    expect(await card.findByRole('heading', { name: 'How it works' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rules and example for "Quick notes"' }));
    expect(panel.hidden).toBe(true);
  });
});
