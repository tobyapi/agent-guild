import { env } from 'node:process';
import { describe, expect, it } from 'vitest';
import type { Message, MessageKind } from '@/shared/types/domain';
import { buildTimeline, createTimelineRows, GROUP_WINDOW_MS } from './timeline';

const base = new Date(2026, 10, 8, 10, 0).getTime();
let counter = 0;

function message(authorId: string, offsetMs: number, kind: MessageKind = 'chat'): Message {
  counter += 1;
  return {
    id: `m${counter}`,
    seq: counter,
    channelId: 'c',
    authorId,
    content: `本文${counter}`,
    attachments: [],
    kind,
    mentions: [],
    replyToId: null,
    rootId: `m${counter}`,
    depth: 0,
    delegationId: null,
    createdAt: base + offsetMs,
  };
}

const shape = (messages: Message[]) =>
  buildTimeline(messages).map((item) =>
    item.type === 'group' ? `${item.authorId}×${item.messages.length}` : item.type,
  );

describe('buildTimeline', () => {
  it('先頭に日付の区切りを入れ、同じ人の連続投稿をまとめる', () => {
    expect(shape([message('a', 0), message('a', 60_000), message('b', 120_000)])).toEqual(['day', 'a×2', 'b×1']);
  });

  it('間隔が空いたら別のまとまりにする', () => {
    expect(shape([message('a', 0), message('a', GROUP_WINDOW_MS + 1)])).toEqual(['day', 'a×1', 'a×1']);
  });

  it('システム発言は単独で置き、前後のまとまりを切る', () => {
    expect(shape([message('a', 0), message('system', 1000, 'system'), message('a', 2000)])).toEqual([
      'day',
      'a×1',
      'system',
      'a×1',
    ]);
  });

  it('自発投稿とエラー発言は、続いていても必ず新しいまとまりを始める', () => {
    const messages = [
      message('a', 0),
      message('a', 1000, 'autonomous'),
      message('a', 2000, 'autonomous'),
      message('a', 3000, 'error'),
      message('a', 4000, 'error'),
      message('a', 5000),
    ];
    expect(shape(messages)).toEqual(['day', 'a×1', 'a×1', 'a×1', 'a×1', 'a×1', 'a×1']);
  });

  it('途中経過は途中経過同士でまとめ、そのあとの返答は新しいまとまりにする', () => {
    const messages = [
      message('a', 0, 'progress'),
      message('a', 60_000, 'progress'),
      message('a', 120_000),
      message('a', 130_000),
    ];
    expect(shape(messages)).toEqual(['day', 'a×2', 'a×2']);
    expect(shape([message('a', 0), message('a', 1000, 'progress')])).toEqual(['day', 'a×1', 'a×1']);
  });

  it('breaksGroup が真の発言（割り振りの結果・まとめ）は、続いていても新しいまとまりを始める', () => {
    const first = message('a', 0);
    const result = message('a', 1000);
    const groups = buildTimeline([first, result, message('a', 2000)], (candidate) => candidate.id === result.id);
    expect(groups.map((item) => (item.type === 'group' ? item.messages.map((entry) => entry.id) : item.type))).toEqual([
      'day',
      [first.id],
      [result.id, expect.any(String) as unknown],
    ]);
  });

  it('日付が変わったら区切りを入れる', () => {
    const nextDay = 24 * 60 * 60 * 1000;
    expect(shape([message('a', 0), message('a', nextDay)])).toEqual(['day', 'a×1', 'day', 'a×1']);
  });

  it('空の一覧は空', () => {
    expect(buildTimeline([])).toEqual([]);
  });
});

describe('createTimelineRows', () => {
  it('東京から UTC に切り替えた後の新着で、日付の区切りと連投の見出しを更新する', () => {
    const original = env.TZ;
    try {
      const start = Date.parse('2026-01-01T14:59:00Z') - base;
      const log = [0, 120_000, 180_000].map((offset) => message('a', start + offset));
      const select = createTimelineRows(() => false);
      env.TZ = 'Asia/Tokyo';
      expect(select(log.slice(0, 2)).map((row) => row.type)).toEqual(['day', 'head', 'day', 'head']);
      env.TZ = 'UTC';
      expect(select(log).map((row) => row.type)).toEqual(['day', 'head', 'tail', 'tail']);
    } finally {
      if (original === undefined) delete env.TZ;
      else env.TZ = original;
    }
  });

  it('追加前の行を保ち、直前が連投の途中・日替わり・システム・割り振りでも全件と同じ並びにする', () => {
    const day = 24 * 60 * 60 * 1000;
    const result = message('a', day + 1000);
    const breaks = (item: Message) => item.id === result.id;
    const select = createTimelineRows(breaks);
    const log = [
      message('a', 0),
      message('a', 1000),
      message('a', 2000),
      message('a', day),
      result,
      message('a', day + 2000),
      message('system', day + 3000, 'system'),
      message('a', day + 4000),
      message('a', day + 5000, 'progress'),
      message('a', day + 6000, 'progress'),
    ];
    let before = select([]);
    for (let count = 1; count <= log.length; count++) {
      const messages = log.slice(0, count);
      const rows = select(messages);
      expect(rows).toEqual(createTimelineRows(breaks)(messages));
      before.forEach((row, i) => expect(rows[i]).toBe(row));
      before = rows;
    }
    expect(before.map((row) => row.type)).toEqual([
      'day',
      'head',
      'tail',
      'tail',
      'day',
      'head',
      'head',
      'tail',
      'system',
      'head',
      'head',
      'tail',
    ]);
  });

  it('一括追記・過去の追加・同じ ID の差し替え・途中挿入・短縮を区別する', () => {
    const [earlier, a, b, c, d] = [
      message('b', 0),
      message('a', 1),
      message('a', 2),
      message('a', 3),
      message('a', 4),
    ] as const;
    const breaks = () => false;
    const select = createTimelineRows(breaks);
    for (const log of [
      [a],
      [a, c, d],
      [earlier, a, c, d],
      [earlier, a, b, c, d],
      [a, b, c],
      [a, { ...b, authorId: 'b' }, c, d],
      [],
      [b],
    ]) {
      expect(select(log)).toEqual(createTimelineRows(breaks)(log));
    }
  });
});
