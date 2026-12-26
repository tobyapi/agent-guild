import { describe, expect, it } from 'vitest';
import snapshot from '../../../contracts/ipc/snapshot.json';
import type { Agent, AgentTemplate, RoleName } from '@/shared/types/domain';
import { assignedChannelRole, behaviorIn, newChannelRole, roleTextIn } from './channelRoles';

const TEMPLATES = snapshot.templates as AgentTemplate[];
const agent = (id: string, tags: string[]) =>
  ({ id, tags, unmentioned: 'lead', consultable: true, canDelegate: true }) as unknown as Agent;

describe('behaviorIn（行がないとき）', () => {
  it('保存したスイッチではなく、新しく作った人の行と同じ役割の既定で動く', () => {
    const worker = agent('w', ['作業者']);
    const { unmentioned, consultable, canDelegate } = newChannelRole(TEMPLATES, worker);
    expect(behaviorIn({ roles: [] }, worker, TEMPLATES)).toMatchObject({ unmentioned, consultable, canDelegate });
    expect(behaviorIn({ roles: [] }, worker, TEMPLATES).canDelegate).toBe(false);
  });

  it('役割表にない肩書きは全部オフ', () => {
    expect(behaviorIn({ roles: [] }, agent('f', ['独自タグ']), TEMPLATES)).toMatchObject({
      unmentioned: 'ignore',
      consultable: false,
      canDelegate: false,
    });
  });
});

describe('behaviorIn（行があるとき）', () => {
  it('行の役割の既定で決まり、行のスイッチの保存値は読まない', () => {
    const worker = agent('w', ['作業者']);
    for (const role of ['role-manager', 'role-worker', 'role-expert', 'role-ideator', null] as const) {
      const expected = assignedChannelRole(TEMPLATES, 'w', role);
      const on = { ...expected, unmentioned: 'lead' as const, consultable: true, canDelegate: true, notify: true };
      const off = {
        ...expected,
        unmentioned: 'ignore' as const,
        consultable: false,
        canDelegate: false,
        notify: false,
      };
      for (const row of [on, off]) expect(behaviorIn({ roles: [row] }, worker, TEMPLATES)).toEqual(expected);
    }
  });
});

describe('roleTextIn（見せる担当）', () => {
  const textOf = (id: string) => TEMPLATES.find((template) => template.id === id)!.defaults.role;
  const textIn = (role: RoleName | null, saved: string) =>
    roleTextIn(
      { roles: [assignedChannelRole(TEMPLATES, 'w', role)] },
      { ...agent('w', ['作業者']), role: saved },
      TEMPLATES,
    );

  it('どの役割・どの言語の書き出しでも、いまの役割のいまの言語の文になる', () => {
    const saved = TEMPLATES.flatMap((template) => template.roleTexts);
    expect(saved).toContain(
      'Carry research, creation, implementation, and testing through as one continuous job and finish it',
    );
    for (const text of saved) {
      expect(textIn('role-manager', text)).toBe(textOf('manager'));
      expect(textIn(null, text)).toBe('');
    }
    expect(textIn('role-manager', ` ${textOf('worker')}\n`)).toBe(textOf('manager'));
  });

  it('行のないチャンネルでは、先頭タグの役割の文になる', () => {
    expect(roleTextIn({ roles: [] }, { ...agent('w', ['作業者']), role: textOf('manager') }, TEMPLATES)).toBe(
      textOf('worker'),
    );
  });

  it('利用者が書いた文と空の担当は、そのまま', () => {
    for (const text of ['議事録をまとめる', `${textOf('worker')}。急ぎを優先`, '']) {
      expect(textIn('role-manager', text)).toBe(text);
      expect(textIn(null, text)).toBe(text);
    }
  });
});
