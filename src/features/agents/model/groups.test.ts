import { describe, expect, it } from 'vitest';
import type { Agent, ChannelRole } from '@/shared/types/domain';
import { TEMPLATES } from './fixtures.test-support';
import { groupByRole, neighborRole } from './groups';

const agent = (id: string, tags: string[]) => ({ id, tags, name: id, deletedAt: null }) as unknown as Agent;
const row = (agentId: string, role: string | null): ChannelRole => ({
  agentId,
  role,
  unmentioned: 'ignore',
  consultable: false,
  canDelegate: false,
  notify: false,
});

describe('groupByRole（サイドバーの役割の区分）', () => {
  const agents = [
    agent('boss', ['作業者']),
    agent('old', ['作業者']),
    agent('quiet', ['マネージャー']),
    agent('fresh', ['Expert']),
    agent('free', ['独自タグ']),
  ];
  const channel = { roles: [row('boss', 'role-manager'), row('old', 'ideator'), row('quiet', null)] };

  it('チャンネルの行の役割で分け、空の区分も含めて5つを決まった順に返す', () => {
    const groups = groupByRole(agents, channel, TEMPLATES);
    expect(groups.map((group) => group.role)).toEqual([
      'role-manager',
      'role-worker',
      'role-expert',
      'role-ideator',
      null,
    ]);
    expect(groups.map((group) => group.agents.map((member) => member.id))).toEqual([
      ['boss'], // 先頭タグが作業者でも、行がマネージャーならマネージャー
      [],
      ['fresh'], // 行がない人は先頭タグ（どの言語の表記でも）からの既定
      ['old'], // 古い行の役割表の id も読み替える
      ['quiet', 'free'], // 行が役割なし・行がなく役割表にないタグ
    ]);
    expect(groups.map((group) => group.label)).toEqual(['マネージャー', '作業者', '専門家', '発案者', '役割なし']);
    expect(groups[0]?.template?.id).toBe('manager');
    expect(groups[4]?.template).toBeNull();
  });

  it('チャンネルがなければ先頭タグからの既定で並べる', () => {
    const groups = groupByRole(agents, null, TEMPLATES);
    expect(groups[0]?.agents.map((member) => member.id)).toEqual(['quiet']);
    expect(groups[1]?.agents.map((member) => member.id)).toEqual(['boss', 'old']);
  });

  it('キーボードの移動先は隣の区分（端より先はない）', () => {
    expect(neighborRole('role-manager', -1)).toBeUndefined();
    expect(neighborRole('role-manager', 1)).toBe('role-worker');
    expect(neighborRole('role-ideator', 1)).toBeNull();
    expect(neighborRole(null, 1)).toBeUndefined();
    expect(neighborRole(null, -1)).toBe('role-ideator');
  });
});
