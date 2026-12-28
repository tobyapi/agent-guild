import { describe, expect, it } from 'vitest';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Agent, AgentTemplate } from '@/shared/types/domain';
import { mentionChipTargets } from './chipTargets';

const agent = (id: string, name: string, tags: string[], deletedAt: number | null = null) =>
  ({ id, name, tags, deletedAt }) as Agent;

const templates = [
  { id: 'worker', accent: 'worker', roleTags: ['作業者', 'Worker'], defaults: { tags: ['作業者'] } },
  { id: 'expert', accent: 'expert', roleTags: ['レビュアー', '専門家', 'Expert'], defaults: { tags: ['レビュアー'] } },
  { id: 'plain', accent: null, roleTags: ['記録'], defaults: { tags: ['記録'] } },
] as AgentTemplate[];

describe('mentionChipTargets', () => {
  it('エージェントはそのチャンネルでの役割の色（タグの色ではない）、役割なしは null（中立）、自分は human', () => {
    const agents = [
      agent('hal', 'ハル', ['作業者', '専門家']),
      agent('logica', 'ロジカ', ['専門家']),
      agent('memo', 'メモ', ['作業者']),
      agent('blank', 'ブランク', []),
    ];
    const row = { unmentioned: 'ignore', consultable: false, canDelegate: false, notify: false } as const;
    const channel = {
      roles: [
        { ...row, agentId: 'hal', role: 'role-expert' },
        { ...row, agentId: 'logica', role: null },
      ],
    };
    // メモは行がないので先頭タグからの既定
    expect(mentionChipTargets(agents, templates, channel, { name: 'ユーザー' })).toEqual([
      { id: 'hal', name: 'ハル', kind: 'agent', accent: 'expert' },
      { id: 'logica', name: 'ロジカ', kind: 'agent', accent: null },
      { id: 'memo', name: 'メモ', kind: 'agent', accent: 'worker' },
      { id: 'blank', name: 'ブランク', kind: 'agent', accent: null },
      { id: HUMAN_ID, name: 'ユーザー', kind: 'human', accent: 'human' },
    ]);
  });

  it('削除済みは既定の色。同じ名前の現役か自分がいれば、削除済みはチップにしない', () => {
    const agents = [agent('old', 'ソラ', ['作業者'], 1), agent('new', 'ｿﾗ', ['専門家']), agent('gone', 'ギア', [], 2)];
    expect(
      mentionChipTargets(agents, templates, { roles: [] }, { name: 'ギア' }).map((target) => [
        target.id,
        target.accent,
      ]),
    ).toEqual([
      ['new', 'expert'],
      [HUMAN_ID, 'human'],
    ]);
    expect(
      mentionChipTargets([agent('gone', 'ギア', [], 2)], templates, { roles: [] }, { name: 'ユーザー' }),
    ).toContainEqual({
      id: 'gone',
      name: 'ギア',
      kind: 'deleted',
      accent: null,
    });
  });
});
