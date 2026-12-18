import { describe, expect, it } from 'vitest';
import { applyLanguage, currentLanguage } from '@/shared/i18n';
import type { Agent } from '@/shared/types/domain';
import { activityPhrase, describeActivity, splitVisible } from './activity';
import { createAuthorResolver } from './authors';
import { noticeIcon, splitLeadingName } from './systemNotice';

describe('activityPhrase / describeActivity', () => {
  it('考え中・書いています などはそのまま「が」をつなぐ', () => {
    expect(describeActivity('ハル', '考え中…')).toBe('ハル が考え中…');
    expect(describeActivity('ハル', '書いています…')).toBe('ハル が書いています…');
  });

  it('「名詞: 〜」は「名詞中: 〜」にし、英数字で始まるときは半角スペースを挟む', () => {
    expect(describeActivity('ハル', 'Web検索: Unity URP')).toBe('ハル が Web検索中: Unity URP');
    expect(activityPhrase('スキルを参照: code-review')).toBe('がスキルを参照中: code-review');
    expect(activityPhrase('コマンド実行: npm test')).toBe('がコマンド実行中: npm test');
  });

  it('「〜しています: 〜」はそのまま', () => {
    expect(describeActivity('ハル', 'ページを読んでいます: https://example.com/')).toBe(
      'ハル がページを読んでいます: https://example.com/',
    );
  });
});

describe('splitVisible', () => {
  it('2 人までは全員、3 人以上は 2 人と残りの人数', () => {
    expect(splitVisible(['a', 'b'])).toEqual({ visible: ['a', 'b'], hidden: 0 });
    expect(splitVisible(['a', 'b', 'c', 'd'])).toEqual({ visible: ['a', 'b'], hidden: 2 });
  });
});

describe('noticeIcon / splitLeadingName', () => {
  it('決まった言い回しからアイコンを選び、知らない文面は other', () => {
    expect(noticeIcon('ロジカ がチャンネルに参加しました')).toBe('join');
    expect(noticeIcon('停止しました')).toBe('stop');
    expect(noticeIcon('ようこそ')).toBe('other');
  });

  it('先頭の名前を強調できるように分ける（長い名前を優先）', () => {
    expect(splitLeadingName('ハルカ がチャンネルに参加しました', ['ハル', 'ハルカ'])).toEqual({
      name: 'ハルカ',
      rest: ' がチャンネルに参加しました',
    });
    expect(splitLeadingName('停止しました', ['ハル'])).toBeNull();
  });
});

describe('createAuthorResolver', () => {
  const agents = [
    {
      id: 'hal',
      name: 'ハル',
      avatar: '🌱',
      color: '#cb9d2a',
      tags: ['作業者', 'リサーチ'],
      backend: 'claude',
      deletedAt: null,
    },
    { id: 'sora', name: 'ソラ', avatar: '🛠️', color: '#22b5e1', tags: ['作業者'], backend: 'codex', deletedAt: 1 },
  ] as Agent[];
  const me = { name: 'あなた', avatar: '🙂', color: '#f0ba5f', frame: '' };
  const resolve = createAuthorResolver(agents, me);

  it('人間・エージェント・削除済み・不明を見分ける', () => {
    expect(resolve('me')).toMatchObject({ name: 'あなた', tag: null, human: true });
    expect(resolve('hal')).toMatchObject({ name: 'ハル', tag: '作業者', backend: 'claude', deleted: false });
    expect(resolve('sora')).toMatchObject({ name: 'ソラ', tag: null, backend: null, deleted: true });
    expect(resolve('ghost')).toMatchObject({ deleted: true, tag: null });
  });

  it('同じ resolver 内では発言者 ID ごとに表示を再利用する', () => {
    const ids = ['me', 'hal', 'sora', 'ghost', 'other'];
    const views = ids.map(resolve);
    expect(new Set(views).size).toBe(ids.length);
    ids.forEach((id, index) => expect(resolve(id)).toBe(views[index]));
  });

  it('新しい resolver は改名・画像変更・削除を反映し、前の表示を引き継がない', () => {
    const updated = agents.map((agent) => ({ ...agent, name: '秋', avatar: '🍂', deletedAt: 2 }));
    const next = createAuthorResolver(updated, { ...me, name: '私' });
    for (const id of ['me', 'hal', 'sora', 'ghost']) expect(next(id)).not.toBe(resolve(id));
    expect(next('me').name).toBe('私');
    expect(next('hal')).toMatchObject({ name: '秋', avatar: '🍂', deleted: true, tag: null, backend: null, frame: '' });
    expect(resolve('hal').name).toBe('ハル');
  });

  it('同じ resolver でも言語を切り替えると不明の表示が変わる', () => {
    const previous = currentLanguage();
    try {
      applyLanguage('ja');
      const ja = resolve('ghost');
      applyLanguage('en');
      const en = resolve('ghost');
      expect(ja.name).toBe('（不明なメンバー）');
      expect(en.name).toBe('(Unknown member)');
      // アバターは名前の頭文字（括弧）ではなく「?」
      expect([ja.avatar, en.avatar]).toEqual(['?', '?']);
      expect(resolve('ghost')).toBe(en);
      applyLanguage('ja');
      expect(resolve('ghost').name).toBe(ja.name);
    } finally {
      applyLanguage(previous);
    }
  });
});
