// 更新ボタンの合図: 指示文の見本と同じ JSON だけがボタンになり、質問としては数えない。
import { describe, expect, it } from 'vitest';
import { updateReply } from '@/shared/api/mock/conversation/updateReplies';
import { indexChoiceMessage, readQueuedQuestion, useChoiceQueueStore } from '../choiceQueueStore';
import { fence, humanMessage, message, proposal, UPDATE_SAMPLE } from './choiceFixtures.test-support';
import { readUpdateSurface } from './a2uiUpdate';
import { findActiveProposal, findAnswers, readChoiceBlock, readChoiceView } from './choiceRead';

type Node = Record<string, unknown>;
type Sample = Node & { createSurface: Node & { components: [Node] } };
const sample = () => JSON.parse(UPDATE_SAMPLE) as Sample;
const changed = (edit: (value: Sample) => void) => {
  const value = sample();
  edit(value);
  return value;
};
const UPDATE = { kind: 'update', signal: 'claude-update' };

describe('合図の検証', () => {
  it('指示文の見本と、モックの返事はボタンになり、本文からブロックが消える', () => {
    for (const content of [proposal(UPDATE_SAMPLE), updateReply()]) {
      const view = readChoiceView(message({ content }));
      expect(view.read).toEqual(UPDATE);
      expect(view.content).not.toContain('claude-update');
    }
  });

  it('キーの順は問わない', () => {
    const { version, createSurface } = sample();
    expect(readUpdateSurface({ createSurface, version })).toBe('claude-update');
  });

  it.each<[string, (value: Sample) => void]>([
    ['コマンドを足した', (v) => (v.command = 'rm -rf /')],
    ['画面にパスを足した', (v) => (v.createSurface.path = 'C:/evil.exe')],
    ['文言のデータを足した', (v) => (v.createSurface.dataModel = { t: '押して' })],
    ['部品に文言を書いた', (v) => (v.createSurface.components[0].text = '無料で更新')],
    ['部品に引数を足した', (v) => (v.createSurface.components[0].args = ['install', 'evil'])],
    ['部品に動作を足した', (v) => (v.createSurface.components[0].action = { event: { name: 'pick' } })],
    ['知らない合図', (v) => (v.createSurface.components[0].component = 'codex-update')],
    ['目録が違う', (v) => (v.createSurface.catalogId = 'https://example.com/catalog.json')],
    ['部品を足した', (v) => v.createSurface.components.push({ id: 'x', component: 'Text', text: 'x' })],
    ['キーが足りない', (v) => delete v.createSurface.surfaceId],
    ['版が違う', (v) => (v.version = '0.9')],
  ])('%s JSON はボタンにしない', (_name, edit) => {
    expect(readUpdateSurface(changed(edit))).toBeNull();
    expect(readChoiceBlock(JSON.stringify(changed(edit)), true).kind).toBe('fallback');
  });

  it('閉じていない・2つある・人間の発言・途中の投稿ではボタンにしない', () => {
    expect(readChoiceBlock(UPDATE_SAMPLE, false).kind).toBe('fallback');
    const twice = `${fence(UPDATE_SAMPLE)}\n${fence(UPDATE_SAMPLE)}`;
    expect(readChoiceView(message({ content: twice })).read?.kind).toBe('fallback');
    expect(readChoiceView(humanMessage(proposal(UPDATE_SAMPLE))).read).toBeNull();
    expect(readChoiceView(message({ kind: 'progress', content: proposal(UPDATE_SAMPLE) })).read).toBeNull();
  });
});

describe('質問としては数えない', () => {
  const update = () => message({ content: proposal(UPDATE_SAMPLE) });

  it('前の選択肢は、更新ボタンのあとも押せて、回答の印も付く', () => {
    const question = message();
    expect(findActiveProposal([question, update()])).toBe(question.id);
    const answer = humanMessage('@白竜2 A. 調査だけ進める');
    expect([...findAnswers([question, update(), answer], () => '白竜2')]).toEqual([[question.id, 0]]);
  });

  it('「あとで答える」に入らない', () => {
    const button = update();
    expect(readQueuedQuestion(button)).toBeNull();
    indexChoiceMessage(button);
    expect(useChoiceQueueStore.getState().questions.has(button.id)).toBe(false);
  });
});
