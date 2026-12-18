import { describe, expect, it } from 'vitest';
import { loadVoiceCard, VOICE_MODES } from '@/shared/lib/voice';
import { parseVoiceCard } from './voiceCard';

const CARD = [
  '# 走り書き',
  '',
  '別名：書き散らし',
  '',
  '## 表現の仕組み',
  '',
  '名詞句と短文で出来事の骨格を列挙する。',
  '続きの行。',
  '',
  '別の段落。',
  '',
  '## 短い応答例',
  '',
  '相手：鍵はどうなった？',
  '',
  '```text',
  '持ち主、受領済み。',
  '  届けて十分後、司書から連絡。',
  '```',
  '',
  '## 見た目の使い分け',
  '',
  '- 選ぶ場面：短い観察を区切る。',
  '- 使わない場面：読む順序を崩さない。',
].join('\r\n');

describe('parseVoiceCard', () => {
  it('最初の小見出しより前を捨て、見出し・段落・コード・箇条書きに分ける', () => {
    expect(parseVoiceCard(CARD)).toEqual([
      { kind: 'heading', text: '表現の仕組み' },
      { kind: 'paragraph', text: '名詞句と短文で出来事の骨格を列挙する。\n続きの行。' },
      { kind: 'paragraph', text: '別の段落。' },
      { kind: 'heading', text: '短い応答例' },
      { kind: 'paragraph', text: '相手：鍵はどうなった？' },
      { kind: 'code', text: '持ち主、受領済み。\n  届けて十分後、司書から連絡。' },
      { kind: 'heading', text: '見た目の使い分け' },
      { kind: 'list', items: ['選ぶ場面：短い観察を区切る。', '使わない場面：読む順序を崩さない。'] },
    ]);
  });

  it('小見出しがなければ何も出さず、閉じ忘れたコードも読めたところまで出す', () => {
    expect(parseVoiceCard('# 題だけ\n\n使い方：短い報告')).toEqual([]);
    expect(parseVoiceCard('## 例\n```text\n途中まで')).toEqual([
      { kind: 'heading', text: '例' },
      { kind: 'code', text: '途中まで' },
    ]);
  });

  it('HTML らしい文字もそのまま文字として持つ', () => {
    expect(parseVoiceCard('## 例\n<img src=x onerror=alert(1)>')).toEqual([
      { kind: 'heading', text: '例' },
      { kind: 'paragraph', text: '<img src=x onerror=alert(1)>' },
    ]);
  });

  it.each(['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko'] as const)(
    '%s の同梱カードは、どれも見出しと例のコードを持つ',
    async (language) => {
      for (const mode of VOICE_MODES) {
        const blocks = parseVoiceCard((await loadVoiceCard(mode.id, language)) ?? '');
        expect(blocks[0]?.kind, mode.id).toBe('heading');
        expect(
          blocks.some((block) => block.kind === 'code' && block.text.trim() !== ''),
          mode.id,
        ).toBe(true);
        expect(
          blocks.some((block) => block.kind === 'paragraph'),
          mode.id,
        ).toBe(true);
      }
    },
  );
});
