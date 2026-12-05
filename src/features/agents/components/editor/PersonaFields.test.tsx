// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { newDraft } from '../../model/draft';
import { personalities } from '../../model/personas/personalities';
import { tones } from '../../model/personas/tones';
import { PersonaFields } from './PersonaFields';

function Editor({ onSubmit }: { onSubmit?: () => void }) {
  const [draft, setDraft] = useState(() => ({
    ...newDraft(undefined, [], 0),
    personality: '以前からの性格設定',
    tone: tones()[0]!.text,
    voice: { styles: ['mivg', 'oftg'] },
  }));
  return (
    <form onSubmit={onSubmit}>
      <PersonaFields draft={draft} update={(key, value) => setDraft((current) => ({ ...current, [key]: value }))} />
    </form>
  );
}

const tab = (name: string | RegExp) => screen.getByRole('tab', { name });
const tabSummary = (name: string) => document.getElementById(tab(name).getAttribute('aria-describedby')!)?.textContent;
const panel = () => within(screen.getByRole('tabpanel'));
const personality = () => panel().getByRole<HTMLTextAreaElement>('textbox', { name: /^性格/ });

beforeEach(() => applyLanguage('ja'));
afterEach(cleanup);

describe('性格・口調・文体の設定', () => {
  it('保存されていた3軸の設定を示し、矢印キーで切り替えられる', () => {
    render(<Editor />);
    const personalityTab = tab('性格');
    const toneTab = tab('口調');
    const styleTab = tab('会話の文体');
    expect(tabSummary('性格')).toBe('自由入力');
    expect(tabSummary('口調')).toBe('丁寧語');
    expect(tabSummary('会話の文体')).toBe('走り書き ほか1件');
    expect(personalityTab.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(personalityTab, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(toneTab);
    expect(panel().getByText(/確認しました。次の手順で進めますね。/)).toBeTruthy();
    fireEvent.keyDown(toneTab, { key: 'End' });
    expect(document.activeElement).toBe(styleTab);
    const selected = within(panel().getByRole('list', { name: '選択中の文体' }));
    expect(selected.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['走り書き', '用語ほどき']);
    fireEvent.keyDown(styleTab, { key: 'Home' });
    expect(document.activeElement).toBe(personalityTab);
    expect(personality().value).toBe('以前からの性格設定');
  });

  it('候補を見るだけでは変更せず、置き換えと追記はそれぞれ元に戻せる', () => {
    render(<Editor />);
    const preset = personalities().find(({ id }) => id === 'careful')!;
    const card = panel().getByText(preset.label, { selector: 'summary > span' }).closest('details')!;
    fireEvent.click(card.querySelector('summary')!);
    expect(card.open).toBe(true);
    expect(personality().value).toBe('以前からの性格設定');
    fireEvent.click(within(card).getByRole('button', { name: '置き換える' }));
    expect(personality().value).toBe(preset.text);
    expect(document.activeElement).toBe(personality());
    expect(tabSummary('性格')).toBe('慎重・堅実');
    expect(within(card).getByText('選択中')).toBeTruthy();
    fireEvent.click(panel().getByRole('button', { name: '元に戻す' }));
    expect(personality().value).toBe('以前からの性格設定');

    fireEvent.click(within(card).getByRole('button', { name: '追記' }));
    expect(personality().value).toBe(`以前からの性格設定。${preset.text}`);
    fireEvent.click(panel().getByRole('button', { name: '元に戻す' }));
    expect(personality().value).toBe('以前からの性格設定');
    fireEvent.change(personality(), { target: { value: '' } });
    expect(tabSummary('性格')).toBe('未設定');
  });

  it('口調の例文で候補を探せ、検索の Enter は編集フォームへ送らない', () => {
    const submit = vi.fn();
    render(<Editor onSubmit={submit} />);
    fireEvent.click(tab(/^口調/));
    const search = panel().getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'ついでに直して' } });
    expect(panel().queryByText('丁寧語', { selector: 'summary > span' })).toBeNull();
    expect(panel().getByText('ツンデレ', { selector: 'summary > span' })).toBeTruthy();
    expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false);
    expect(submit).not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: 'no matching preset' } });
    expect(panel().getByText(/一致するプリセットはありません/)).toBeTruthy();
  });
});
