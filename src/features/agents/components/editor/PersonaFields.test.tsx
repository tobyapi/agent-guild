// @vitest-environment jsdom
import { useCallback, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { agentsApi } from '../../api';
import { newDraft } from '../../model/draft';
import type { AgentDraft, DraftUpdate } from '../../model/draft';
import * as catalog from '../../model/personas/personalities';
import { tones } from '../../model/personas/tones';
import * as voiceCatalog from '../../model/voiceCatalog';
import { PersonaFields } from './PersonaFields';

function Editor({ onSubmit }: { onSubmit?: () => void }) {
  const [draft, setDraft] = useState<AgentDraft>(() => ({
    ...newDraft(undefined, [], 0),
    personality: '以前からの性格設定',
    tone: tones()[0]!.text,
    voice: { styles: ['mivg', 'oftg'] },
  }));
  const update = useCallback<DraftUpdate>((key, value) => setDraft((current) => ({ ...current, [key]: value })), []);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
    >
      <PersonaFields draft={draft} update={update} />
    </form>
  );
}

const tab = (name: string | RegExp) => screen.getByRole('tab', { name });
const tabSummary = (name: string) => document.getElementById(tab(name).getAttribute('aria-describedby')!)?.textContent;
const panel = () => within(screen.getByRole('tabpanel'));
const compassRegion = () => screen.getByRole('region', { name: '思考コンパス' });
const compass = () => within(compassRegion());
const personality = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: /^性格/ });
const presetCard = (label: string) => compass().getByText(label, { selector: 'summary > span' }).closest('details')!;
/** 思考コンパスに見えている性格の候補の名前 */
const presetTitles = () =>
  [...compassRegion().querySelectorAll('summary > span:first-child')].map((node) => node.firstChild?.textContent);

beforeEach(() => {
  applyLanguage('ja');
  vi.spyOn(agentsApi, 'measurePrompt').mockResolvedValue({ used: 9_000, persona: 600, limit: 24_000 });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('人格タブの4層', () => {
  it('層ごとの見出しを出し、ほかの欄の打鍵では性格の候補と文体の一覧を作り直さない', () => {
    const draft = newDraft(undefined, [], 0);
    const update = vi.fn();
    const presets = vi.spyOn(catalog, 'personalitiesIn');
    const styles = vi.spyOn(voiceCatalog, 'searchVoiceModes');
    const view = render(<PersonaFields draft={draft} update={update} />);
    for (const name of ['職能と個別ルール', '思考コンパス', '声と文体', '場面の使い分け', '固有の音色']) {
      expect(screen.getByRole('heading', { name })).toBeTruthy();
    }
    const search = panel().getByRole<HTMLInputElement>('searchbox');
    fireEvent.change(search, { target: { value: 'ついでに直して' } });
    presets.mockClear();
    styles.mockClear();
    const persona = { ...draft.persona, instructions: '結論から書く' };
    view.rerender(<PersonaFields draft={{ ...draft, name: 'Luna', role: '調べもの', persona }} update={update} />);
    expect(presets).not.toHaveBeenCalled();
    expect(styles).not.toHaveBeenCalled();
    expect(panel().getByRole('searchbox')).toBe(search);
    expect(search.value).toBe('ついでに直して');
    act(() => applyLanguage('en'));
    expect(screen.queryByRole('tab', { name: '口調' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Thinking compass' })).toBeTruthy();
    expect(panel().getByRole('searchbox')).toBe(search);
  });

  it('声と文体のタブで口調・呼び方・会話の文体を切り替え、設定の要約を出す', () => {
    render(<Editor />);
    const toneTab = tab('口調');
    const addressTab = tab('呼び方');
    const styleTab = tab('会話の文体');
    expect(tabSummary('口調')).toBe('丁寧語');
    expect(tabSummary('呼び方')).toBe('未設定');
    expect(tabSummary('会話の文体')).toBe('走り書き ほか1件');
    expect(toneTab.getAttribute('aria-selected')).toBe('true');
    expect(panel().getByText(/確認しました。次の手順で進めますね。/)).toBeTruthy();
    fireEvent.keyDown(toneTab, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(addressTab);
    fireEvent.change(panel().getByRole('textbox', { name: /^一人称/ }), { target: { value: 'ボク' } });
    fireEvent.change(panel().getByRole('textbox', { name: /^口癖・語尾/ }), { target: { value: '〜なのです' } });
    expect(tabSummary('呼び方')).toBe('ボク ほか1件');
    fireEvent.keyDown(addressTab, { key: 'End' });
    expect(document.activeElement).toBe(styleTab);
    const selected = within(panel().getByRole('list', { name: '選択中の文体' }));
    expect(selected.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['走り書き', '用語ほどき']);
    fireEvent.keyDown(styleTab, { key: 'Home' });
    expect(document.activeElement).toBe(toneTab);
    expect(personality().value).toBe('以前からの性格設定');
  });

  it('性格の候補はふだん先頭の数件と選択中のものだけを見せ、すべて表示・検索で残りを出す', () => {
    render(<Editor />);
    const all = catalog.personalities();
    expect(presetTitles()).toEqual(all.slice(0, 6).map((preset) => preset.label));
    const more = compass().getByRole('button', { name: `すべて表示（${all.length} 件）` });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(presetTitles()).toHaveLength(all.length);
    fireEvent.click(compass().getByRole('button', { name: '折りたたむ' }));
    expect(presetTitles()).toHaveLength(6);
    // 選んでいるプリセットは、たたんでいても並びの位置のまま見せる
    fireEvent.change(personality(), { target: { value: all.at(-1)!.text } });
    expect(presetTitles()).toEqual([...all.slice(0, 6), all.at(-1)!].map((preset) => preset.label));
    fireEvent.change(compass().getByRole('searchbox'), { target: { value: 'ツンデレ' } });
    expect(presetTitles()).toEqual(['ツンデレ']);
    expect(compass().queryByRole('button', { name: /^すべて表示/ })).toBeNull();
  });

  it('候補を見るだけでは変更せず、置き換えと追記はそれぞれ元に戻せる', () => {
    render(<Editor />);
    const preset = catalog.personalities().find(({ id }) => id === 'careful')!;
    const card = presetCard(preset.label);
    fireEvent.click(card.querySelector('summary')!);
    expect(card.open).toBe(true);
    expect(personality().value).toBe('以前からの性格設定');
    fireEvent.click(within(card).getByRole('button', { name: '置き換える' }));
    expect(personality().value).toBe(preset.text);
    expect(document.activeElement).toBe(personality());
    expect(within(card).getByText('選択中')).toBeTruthy();
    fireEvent.click(compass().getByRole('button', { name: '元に戻す' }));
    expect(personality().value).toBe('以前からの性格設定');

    fireEvent.click(within(card).getByRole('button', { name: '追記' }));
    expect(personality().value).toBe(`以前からの性格設定。${preset.text}`);
    fireEvent.click(compass().getByRole('button', { name: '元に戻す' }));
    expect(personality().value).toBe('以前からの性格設定');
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
    fireEvent.change(panel().getByRole('textbox', { name: /^口調/ }), { target: { value: '' } });
    expect(tabSummary('口調')).toBe('未設定');
  });
});
