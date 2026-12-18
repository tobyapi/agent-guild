// デモ用の記憶（記憶の手帳と黒板の見た目を確かめる）。
import type { MemoryCard } from '@/shared/types/domain';
import { SEED_IDS } from './seedIds';

const DAY_MS = 24 * 60 * 60 * 1000;

type Seed = Pick<MemoryCard, 'agentId' | 'channelId' | 'kind' | 'class' | 'importance' | 'body'> &
  Partial<Pick<MemoryCard, 'recallCount'>> & { daysAgo: number; archived?: boolean };

const SEEDS: Seed[] = [
  {
    agentId: SEED_IDS.hal,
    channelId: null,
    kind: 'core',
    class: 'lesson',
    importance: 5,
    daysAgo: 30,
    recallCount: 12,
    body: '数値には必ず出典を添える',
  },
  {
    agentId: SEED_IDS.hal,
    channelId: null,
    kind: 'core',
    class: 'note',
    importance: 4,
    daysAgo: 21,
    recallCount: 7,
    body: '利用者は結論から先に読みたい',
  },
  {
    agentId: SEED_IDS.hal,
    channelId: SEED_IDS.lobby,
    kind: 'episode',
    class: 'note',
    importance: 3,
    daysAgo: 6,
    recallCount: 2,
    body: '競合調査の比較表は価格・機能・サポートの3軸で作った',
  },
  {
    agentId: SEED_IDS.hal,
    channelId: null,
    kind: 'episode',
    class: 'lesson',
    importance: 4,
    daysAgo: 12,
    recallCount: 3,
    body: '集計の前に対象期間と単位を確かめる',
  },
  {
    agentId: SEED_IDS.hal,
    channelId: SEED_IDS.lobby,
    kind: 'episode',
    class: 'scratch',
    importance: 2,
    daysAgo: 2,
    body: '金曜日の定例は15時に変更',
  },
  {
    agentId: SEED_IDS.hal,
    channelId: null,
    kind: 'episode',
    class: 'note',
    importance: 1,
    daysAgo: 80,
    archived: true,
    body: '旧サーバーの管理画面は月末に閉じる予定',
  },
  {
    agentId: null,
    channelId: SEED_IDS.lobby,
    kind: 'board',
    class: 'note',
    importance: 4,
    daysAgo: 1,
    body: '目的: 11月の問い合わせ集計を金曜までに出す',
  },
  {
    agentId: SEED_IDS.kaname,
    channelId: SEED_IDS.lobby,
    kind: 'board',
    class: 'note',
    importance: 3,
    daysAgo: 1,
    body: '成果物: reports/inquiries-2026-11.md',
  },
];

/** プロンプトに入るときの字数（`[ID,"本文"]` と改行） */
export function promptChars(id: number, body: string): number {
  return [...body].length + String(id).length + 6;
}

export function demoMemory(now: number): MemoryCard[] {
  return SEEDS.map(({ daysAgo, archived, recallCount = 0, ...seed }, index) => {
    const createdAt = now - daysAgo * DAY_MS;
    return {
      ...seed,
      id: index + 1,
      chars: promptChars(index + 1, seed.body),
      createdAt,
      recallCount,
      lastRecalledAt: recallCount > 0 ? createdAt + DAY_MS : null,
      archivedAt: archived ? now - DAY_MS : null,
    };
  });
}
