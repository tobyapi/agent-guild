// 選択肢の数（2〜5）と、ボタンにできないときの理由（閉じ忘れ・壊れた JSON）
import { expect, it } from 'vitest';
import { labelProblem } from './a2uiChoices';
import { findActiveProposal, findAnswers, readChoiceView, salvageLabels } from './choiceRead';
import {
  fence,
  humanMessage,
  message,
  PROMPT_SAMPLE,
  proposal,
  SAMPLE_LABELS,
  sampleSurface,
  type Surface,
} from './choiceFixtures.test-support';

const read = (content: string) => readChoiceView(message({ content })).read;

const FIVE = ['A. 調べる', 'B. 設計する', 'C. 作る', 'D. 任せる', 'E. 止める'];
const withLabels = (labels: string[]) => proposal(JSON.stringify(withLabelsSurface(labels)));

it.each([2, 3, 4, 5])('turns %i choices into buttons', (count) => {
  expect(read(withLabels(FIVE.slice(0, count)))).toEqual({ kind: 'buttons', labels: FIVE.slice(0, count) });
});

it('shows only the first five labels as text when there are six choices', () => {
  const six = withLabels([...FIVE, 'F. 別の案']);
  expect(read(six)).toMatchObject({ kind: 'fallback', reason: 'partial', labels: FIVE });
});

it.each([
  ['a skipped prefix', ['A. 調べる', 'B. 作る', 'D. 止める']],
  ['a repeated prefix', ['A. 調べる', 'B. 作る', 'B. 止める']],
])('does not make buttons from %s', (_name, labels) => {
  expect(read(withLabels(labels))).toMatchObject({ kind: 'fallback', reason: 'unsupported', labels });
});

it('accepts D. and E. with full-width prefixes, labels with the same text, and five 60-character labels', () => {
  expect(labelProblem('Ｄ． 任せる', 3)).toBeNull();
  expect(labelProblem('Ｅ． 止める', 4)).toBeNull();
  expect(labelProblem('F. 別の案', 5)).toBe('prefix');
  // 接頭辞が番号ごとに決まっているので、本文が同じでも見分けられる（重複は検査しない）
  expect(read(withLabels(['A. 進める', 'B. 進める']))?.kind).toBe('buttons');
  const long = FIVE.map((label) => `${label.slice(0, 3)}${'あ'.repeat(57)}`);
  expect(read(withLabels(long))).toEqual({ kind: 'buttons', labels: long });
});

it('reads an unclosed block with valid JSON as unsupported, and a broken one as partial however many labels it has', () => {
  const unclosed = (json: string) =>
    readChoiceView(
      message({
        content: `どこまで進める？

${fence(json, false)}`,
      }),
    ).read;
  const five = JSON.stringify(withLabelsSurface(FIVE));
  expect(unclosed(five)).toMatchObject({ kind: 'fallback', reason: 'unsupported', labels: FIVE });
  const cut = PROMPT_SAMPLE.slice(0, PROMPT_SAMPLE.indexOf(']},"components"') + 1);
  expect(salvageLabels(cut)).toEqual(SAMPLE_LABELS);
  expect(unclosed(cut)).toMatchObject({ kind: 'fallback', reason: 'partial', labels: SAMPLE_LABELS });
  expect(read(proposal(cut))).toMatchObject({ kind: 'fallback', reason: 'partial', labels: SAMPLE_LABELS });
});

it('makes a newest proposal with four choices clickable, but not an older one when the newest has six', () => {
  const old = message();
  const four = message({ content: withLabels(FIVE.slice(0, 4)) });
  expect(findActiveProposal([old, four])).toBe(four.id);
  expect(findActiveProposal([old, message({ content: withLabels([...FIVE, 'F. 別の案']) })])).toBeNull();
});

it('marks E. when the human message sent the fifth choice', () => {
  const five = message({ content: withLabels(FIVE) });
  expect([...findAnswers([five, humanMessage(`@白竜2 ${FIVE[4]}`)], () => '白竜2')]).toEqual([[five.id, 4]]);
});

function withLabelsSurface(labels: string[]): Surface {
  const surface = sampleSurface();
  surface.createSurface.dataModel.o = labels.map((t) => ({ t }));
  return surface;
}
