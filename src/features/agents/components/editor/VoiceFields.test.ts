// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

describe('会話文体の編集欄', () => {
  it('文体を分類ごとに表示し、初期状態はすべて未選択', () => {
    render(createElement(Editor));
    for (const [name, count] of [
      ['組み立て', 7],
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
    for (const name of ['走り書き', ...otherStyles]) {
      fireEvent.click(checkbox(name));
    }
    fireEvent.click(checkbox('舞台台詞'));
    expect(checkbox('走り書き').checked).toBe(false);
    expect(checkbox('舞台台詞').checked).toBe(true);
    fireEvent.click(checkbox('断片的な会話'));
    expect(checkbox('舞台台詞').checked).toBe(false);
    expect(checkbox('断片的な会話').checked).toBe(true);
    expect(latest()).toEqual({ styles: ['o24l', 'hs0y', 't9ju', 'y1xx', 'f368'] });
    for (const name of ['断片的な会話', ...otherStyles]) {
      fireEvent.click(checkbox(name));
    }
    expect(latest()).toEqual({ styles: [] });
  });
});
