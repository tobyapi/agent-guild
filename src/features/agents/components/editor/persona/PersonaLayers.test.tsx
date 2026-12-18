// @vitest-environment jsdom
// 人格タブの各層の入力が、update('persona', 次の人格) で下書きに入ること
import { useCallback, useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOTIF_TIMBRES } from '@/features/sounds';
import { applyLanguage } from '@/shared/i18n';
import { PERSONA_INSTRUCTIONS_MAX, PERSONA_SLOT_MAX } from '@/shared/lib/persona';
import type { Persona } from '@/shared/types/domain';
import { agentsApi } from '../../../api';
import { newDraft } from '../../../model/draft';
import type { AgentDraft, DraftUpdate } from '../../../model/draft';
import { checkInstructions } from '../../../model/personaEdit';
import { PersonaFields } from '../PersonaFields';

const updates = vi.fn<(key: keyof AgentDraft, value: unknown) => void>();
const touched = vi.fn();

function Editor() {
  const [draft, setDraft] = useState<AgentDraft>(() => newDraft(undefined, [], 0));
  const [blurred, setBlurred] = useState(false);
  const update = useCallback<DraftUpdate>((key, value) => {
    updates(key, value);
    setDraft((current) => ({ ...current, [key]: value }));
  }, []);
  const touch = useCallback(() => {
    touched();
    setBlurred(true);
  }, []);
  const error = blurred ? (checkInstructions(draft.persona.instructions) ?? undefined) : undefined;
  return <PersonaFields draft={draft} update={update} error={error} touch={touch} />;
}

/** 最後に保存の流れへ渡した人格 */
const persona = () => updates.mock.calls.filter(([key]) => key === 'persona').at(-1)?.[1] as Persona | undefined;
const region = (name: string) => within(screen.getByRole('region', { name }));

beforeEach(() => {
  applyLanguage('ja');
  updates.mockClear();
  touched.mockClear();
  vi.spyOn(agentsApi, 'measurePrompt').mockResolvedValue({ used: 9_000, persona: 600, limit: 24_000 });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('思考コンパス', () => {
  it('スライダーで軸を変え、両端の言葉といまの段階を読み上げ、指定なしに戻せる', () => {
    render(<Editor />);
    const boldness = region('思考コンパス').getByRole<HTMLInputElement>('slider', { name: '判断' });
    expect(boldness.getAttribute('aria-valuetext')).toBe('指定なし');
    const poles = boldness.getAttribute('aria-describedby')!.split(' ');
    expect(poles.map((id) => document.getElementById(id)?.textContent)).toEqual(['慎重・検証重視', '大胆・試行重視']);
    const reset = region('思考コンパス').getByRole<HTMLButtonElement>('button', { name: '指定なしに戻す' });
    expect(reset.disabled).toBe(true);

    fireEvent.change(boldness, { target: { value: '-1' } });
    fireEvent.change(region('思考コンパス').getByRole('slider', { name: '発想' }), { target: { value: '2' } });
    expect(persona()?.axes).toEqual({ boldness: -1, empathy: 0, divergence: 2 });
    expect(boldness.getAttribute('aria-valuetext')).toBe('慎重寄り');
    expect(region('思考コンパス').getByText('発想を広げる')).toBeTruthy();

    fireEvent.click(reset);
    expect(persona()?.axes).toEqual({ boldness: 0, empathy: 0, divergence: 0 });
    expect(reset.disabled).toBe(true);
  });
});

describe('個別の仕事ルール', () => {
  it('文字数を数え、上限を超えたら数を赤くし、欄を離れるとエラーを出す', () => {
    render(<Editor />);
    const field = region('職能と個別ルール').getByRole<HTMLTextAreaElement>('textbox', { name: /^個別の仕事ルール/ });
    fireEvent.change(field, { target: { value: '  変更の前に影響範囲を示す。 ' } });
    expect(persona()?.instructions).toBe('  変更の前に影響範囲を示す。 ');
    // 前後の空白は数えない
    expect(region('職能と個別ルール').getByText('13 / 4,000 文字')).toBeTruthy();

    fireEvent.change(field, { target: { value: 'あ'.repeat(PERSONA_INSTRUCTIONS_MAX + 2) } });
    expect(region('職能と個別ルール').getByText('2 文字オーバー')).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBeNull();
    fireEvent.blur(field);
    expect(touched).toHaveBeenCalled();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(region('職能と個別ルール').getByText('個別の仕事ルールは 4000 文字以内にしてください')).toBeTruthy();
  });
});

describe('声と文体・場面の使い分け・音色', () => {
  it('呼称は上限の文字数までにし、個性の濃さと場面の使い分けを人格に入れる', () => {
    render(<Editor />);
    fireEvent.click(screen.getByRole('tab', { name: '呼び方' }));
    const user = screen.getByRole('textbox', { name: /^あなたの呼び方/ });
    fireEvent.change(user, { target: { value: 'マスター'.repeat(PERSONA_SLOT_MAX) } });
    expect([...(persona()?.address.user ?? '')]).toHaveLength(PERSONA_SLOT_MAX);

    const intensity = within(screen.getByRole('radiogroup', { name: '個性の濃さ' }));
    expect(intensity.getByRole('radio', { name: '標準' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(intensity.getByRole('radio', { name: '濃いめ' }));
    expect(persona()?.intensity).toBe('rich');
    expect(screen.getByText(/語彙・構文・リズムではっきり特徴を出します/)).toBeTruthy();

    const smart = region('場面の使い分け').getByRole<HTMLInputElement>('radio', { name: /^Smart Work Mode/ });
    expect(smart.checked).toBe(true);
    fireEvent.click(region('場面の使い分け').getByRole('radio', { name: /^いつも同じ濃さ/ }));
    expect(persona()?.modulation).toBe('always');
    // 続けて変えても、前の変更を消さない
    expect(persona()?.intensity).toBe('rich');
    expect(persona()?.address.user).toMatch(/^マスター/);
  });

  it('固有の音色の欄を出し、選んだ音色を人格に入れる', () => {
    render(<Editor />);
    const timbre = MOTIF_TIMBRES[0];
    fireEvent.change(region('固有の音色').getByRole('combobox', { name: /^固有の音色/ }), {
      target: { value: timbre },
    });
    expect(persona()?.motif).toMatchObject({ timbre });
  });
});
