// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { applyLanguage } from '@/shared/i18n';
import { DEFAULT_VOICE } from '@/shared/lib/voice';
import type { VoiceSettings } from '@/shared/types/domain';
import { VoiceFields } from './VoiceFields';

const changes = vi.fn<(value: VoiceSettings) => void>();
const latest = (): VoiceSettings | undefined => changes.mock.lastCall?.[0];

function Editor() {
  const [value, setValue] = useState<VoiceSettings>({ ...DEFAULT_VOICE });
  const onChange = (next: VoiceSettings) => {
    changes(next);
    setValue(next);
  };
  return createElement(VoiceFields, { value, onChange });
}

beforeEach(() => applyLanguage('ja'));
afterEach(cleanup);

describe('会話文体の編集欄', () => {
  it('自動・通常・指定を切り替え、強度を変えられる', () => {
    render(createElement(Editor));
    expect(screen.getByLabelText<HTMLSelectElement>('会話の文体').options).toHaveLength(3);
    expect(document.querySelector('datalist')).toBeNull();
    expect(screen.queryByText('使う文体')).toBeNull();
    fireEvent.change(screen.getByLabelText('表現の強さ'), { target: { value: 'strong' } });
    expect(screen.getByLabelText<HTMLSelectElement>('表現の強さ').value).toBe('strong');
    fireEvent.change(screen.getByLabelText('会話の文体'), { target: { value: 'off' } });
    expect(screen.queryByLabelText('表現の強さ')).toBeNull();
  });
  it('旧保存値は自動と表示する', () => {
    render(
      createElement(VoiceFields, {
        value: { mode: '045', intensity: 'weak' },
        onChange: () => undefined,
      }),
    );
    expect(screen.getByLabelText<HTMLSelectElement>('会話の文体').value).toBe('auto');
  });
  it('指定のときだけ文体の一覧を出し、選んだ順に番号を付けて保存値に並べる', () => {
    render(createElement(Editor));
    fireEvent.change(screen.getByLabelText('会話の文体'), { target: { value: 'fixed' } });
    expect(screen.getByText('使う文体')).toBeTruthy();
    expect(screen.getByLabelText('表現の強さ')).toBeTruthy();
    expect(screen.getAllByRole('checkbox')).toHaveLength(27);
    fireEvent.click(screen.getByLabelText('割り込む本音'));
    fireEvent.click(screen.getByLabelText('走り書き'));
    fireEvent.click(screen.getByLabelText('隠喩の語り'));
    expect(latest()).toMatchObject({ mode: 'fixed', styles: ['o24l', 'mivg', 'hs0y'] });
    expect(screen.getByLabelText<HTMLInputElement>('2. 走り書き').checked).toBe(true);
    fireEvent.click(screen.getByLabelText('1. 割り込む本音'));
    expect(latest()?.styles).toEqual(['mivg', 'hs0y']);
    expect(screen.getByLabelText('1. 走り書き')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('会話の文体'), { target: { value: 'auto' } });
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });
  it('指定の検証エラーを一覧の上に出す', () => {
    render(
      createElement(VoiceFields, {
        value: { mode: 'fixed', intensity: 'weak' },
        onChange: () => undefined,
        error: '指定する文体を1つ以上選んでください。',
      }),
    );
    expect(screen.getByText('指定する文体を1つ以上選んでください。')).toBeTruthy();
  });
});
