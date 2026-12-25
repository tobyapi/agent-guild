import { describe, expect, it } from 'vitest';
import snapshot from '../../../contracts/ipc/snapshot.json';
import type { Agent, AgentTemplate } from '@/shared/types/domain';
import { behaviorIn, newChannelRole } from './channelRoles';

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
