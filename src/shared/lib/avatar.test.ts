import { describe, expect, it } from 'vitest';
import { avatarFallback, checkAvatar, isImageAvatar } from './avatar';

describe('isImageAvatar', () => {
  it('ラスター画像の data URL だけを画像とみなす', () => {
    expect(isImageAvatar('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isImageAvatar('data:image/webp;base64,UklGRg==')).toBe(true);
    expect(isImageAvatar('🌱')).toBe(false);
    expect(isImageAvatar('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isImageAvatar('https://example.com/a.png')).toBe(false);
  });

  it.each(['png', 'JPEG', 'Gif', 'WeBp'])('大小文字が混じる %s でも末尾まで検査した結果を保つ', (type) => {
    const header = 'DaTa:ImAgE/' + type + ';BaSe64,';
    const image = header + 'Ab09+/='.repeat(1024);
    for (let i = 0; i < 2; i++) {
      expect(isImageAvatar(image)).toBe(true);
      expect(checkAvatar(image)).toBeNull();
      for (const invalid of [header, image + '!', image + '\n', image + ' ']) {
        expect(isImageAvatar(invalid)).toBe(false);
        expect(checkAvatar(invalid)).not.toBeNull();
      }
    }
  });

  it('空欄と絵文字は短い文字として許し、SVG や外部 URL を画像扱いしない', () => {
    for (const text of ['', '🌱']) {
      expect(isImageAvatar(text)).toBe(false);
      expect(checkAvatar(text)).toBeNull();
    }
    for (const invalid of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/a.png']) {
      expect(isImageAvatar(invalid)).toBe(false);
      expect(checkAvatar(invalid)).not.toBeNull();
    }
  });

  it('多数の異なる画像を挟んでも同じヘッダの正否を取り違えない', () => {
    const image = 'data:image/png;base64,AA==';
    expect(isImageAvatar(image)).toBe(true);
    for (let i = 0; i < 64; i++) expect(isImageAvatar(image + i + '?')).toBe(false);
    expect(isImageAvatar(image)).toBe(true);
  });
});

describe('avatarFallback', () => {
  it('名前の最初の1文字（サロゲートペアも1文字）を返す', () => {
    expect(avatarFallback(' ハル')).toBe('ハ');
    expect(avatarFallback('𠮷田')).toBe('𠮷');
    expect(avatarFallback('')).toBe('?');
  });
});
