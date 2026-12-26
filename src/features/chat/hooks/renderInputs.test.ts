// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { applyAgentsSnapshot } from '@/features/agents';
import { applyProfileSnapshot } from '@/features/profile';
import { createSeedState } from '@/shared/api/mock/seed';
import { applyLanguage } from '@/shared/i18n';
import { createAuthorResolver } from '../model/authors';
import { mentionChipTargets } from '../model/chipTargets';
import { createMarkdownRenderer } from '../model/markdown';
import { sanitizeHtml } from '../model/sanitize';
import { useAuthorResolver } from './useAuthorResolver';
import { useMessageRenderer } from './useMessageRenderer';

const seed = createSeedState(0, null, false);
const agent = { ...seed.agents[0]!, id: 'a', name: 'ハル', tags: ['作業者'], frame: '' };
const template = { ...seed.templates[0]!, roleTags: ['作業者'], accent: 'worker' };
const me = { name: 'アキ', avatar: '🌸', frame: '', color: '#aa3355' };
const content = '@ハル と @アキ ![図](example.txt)';
const room = { roles: [] };
const useInputs = () => ({ resolve: useAuthorResolver(), render: useMessageRenderer(room) });

beforeEach(() => {
  applyLanguage('ja');
  applyAgentsSnapshot([agent], [template]);
  applyProfileSnapshot(me);
});
afterEach(() => {
  cleanup();
  applyAgentsSnapshot([], []);
  applyProfileSnapshot({ name: '', avatar: '', frame: '', color: '' });
  applyLanguage('ja');
});

it('同じ表示の再取得、役割や2番目のタグの変更ではどちらの関数も維持する', () => {
  const { result } = renderHook(useInputs);
  const before = result.current;
  const view = before.resolve('a');
  act(() => {
    applyAgentsSnapshot(structuredClone([agent]), structuredClone([template]));
    applyProfileSnapshot({ ...me });
  });
  expect(result.current.resolve).toBe(before.resolve);
  expect(result.current.render).toBe(before.render);
  act(() => applyAgentsSnapshot([{ ...agent, role: '変更', tags: ['作業者', '相談'] }], [template]));
  expect(result.current.resolve('a')).toBe(view);
  expect(result.current.render).toBe(before.render);
});

it('発言者の表示値が変わるたびに全IDで別の表示を作り、元の resolver の値は残る', () => {
  const { result } = renderHook(useAuthorResolver);
  const original = result.current;
  for (const change of [
    { name: 'ハナ' },
    { avatar: '🍁' },
    { color: '#cc0000' },
    { frame: 'builtin:harbor' },
    { backend: 'other' },
    { deletedAt: 1 },
    { id: 'b' },
  ]) {
    const next = { ...agent, ...change };
    const expected = createAuthorResolver([next], me);
    const before = result.current;
    act(() => applyAgentsSnapshot([next], [template]));
    expect(result.current).not.toBe(before);
    for (const id of ['me', 'a', 'b', 'unknown']) {
      expect(result.current(id)).toEqual(expected(id));
      expect(result.current(id)).not.toBe(before(id));
    }
    act(() => applyAgentsSnapshot([agent], [template]));
  }
  expect(original('a').name).toBe('ハル');
  expect(result.current('a')).not.toBe(original('a'));
});

it('人間の表示値とメンションに必要な値を区別する', () => {
  const { result } = renderHook(useInputs);
  for (const change of [{ avatar: '🍁' }, { color: '#aaa' }, { frame: 'builtin:clockwork' }, { name: 'ケイ' }]) {
    const before = result.current;
    act(() => applyProfileSnapshot({ ...me, ...change }));
    expect(result.current.resolve).not.toBe(before.resolve);
    expect(result.current.resolve('me')).toMatchObject({ ...me, ...change });
    expect(result.current.render === before.render).toBe(!('name' in change));
    act(() => applyProfileSnapshot(me));
  }
});

it('チップの色・削除・言語に追従し、元のサニタイズ結果と一致する', () => {
  const { result } = renderHook(useInputs);
  const before = result.current;
  const first = before.render(content);
  const changed = { ...template, accent: 'expert' };
  act(() => applyAgentsSnapshot([{ ...agent }], [changed]));
  expect(result.current.resolve).toBe(before.resolve);
  expect(result.current.render(content)).not.toBe(first);
  const deleted = { ...agent, deletedAt: 1 };
  act(() => applyAgentsSnapshot([deleted], [changed]));
  const { resolve, render } = result.current;
  const unknown = resolve('missing');
  expect(render(content)).toContain('削除済みのエージェント');
  act(() => applyLanguage('en'));
  expect(result.current.resolve).toBe(resolve);
  expect(resolve('missing')).not.toBe(unknown);
  expect(resolve('missing').name).toBe('(Unknown member)');
  expect(result.current.render).not.toBe(render);
  const markdown = createMarkdownRenderer(mentionChipTargets([deleted], [changed], room, me));
  expect(result.current.render(content)).toBe(sanitizeHtml(markdown(content)));
  expect(result.current.render(content)).toContain('Deleted agent');
});
