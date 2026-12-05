import { describe, expect, it } from 'vitest';
import cases from '../../../contracts/behavior/voice.json';
import { DEFAULT_VOICE, normalizeVoice, VOICE_MODES } from './voice';

describe('会話文体の読み込み', () => {
  it.each(cases)('$input → $expected', ({ input, expected }) => {
    const normalized = normalizeVoice(input);
    expect(normalized).toEqual({ styles: expected });
    expect(normalizeVoice(normalized)).toEqual(normalized);
  });

  it('未保存はいつもの口調にする', () => {
    expect(normalizeVoice()).toEqual(DEFAULT_VOICE);
    expect(DEFAULT_VOICE).toEqual({ styles: [] });
  });

  it('カタログの文体をすべて送っても、組み立ては最初の1つだけ残す', () => {
    expect(VOICE_MODES).toHaveLength(18);
    expect(VOICE_MODES.filter((mode) => mode.group === 'structure')).toHaveLength(5);
    expect(VOICE_MODES.filter((mode) => mode.group === 'rhetoric')).toHaveLength(6);
    expect(VOICE_MODES.filter((mode) => mode.group === 'performance')).toHaveLength(7);
    const all = VOICE_MODES.map((mode) => mode.id);
    expect(normalizeVoice({ styles: all }).styles).toHaveLength(14);
  });
});
