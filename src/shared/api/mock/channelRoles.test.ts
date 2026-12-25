import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentInput } from './agent.test-support';
import { createHarness } from './harness.test-support';
import { SEED_IDS } from './seedIds';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('モックのチャンネルごとの役割', () => {
  it('set_channel_role はそのチャンネルの行だけを役割の既定で置き換え、役割なしは全部オフの行で残す', async () => {
    const { transport } = await createHarness();
    const other = await transport.invoke('create_channel', { name: '別室', topic: '', icon: '', memberIds: [] });
    const lobby = await transport.invoke('set_channel_role', {
      channelId: SEED_IDS.lobby,
      agentId: SEED_IDS.hal,
      role: 'role-manager',
    });
    expect(lobby.roles.find((row) => row.agentId === SEED_IDS.hal)).toEqual({
      agentId: SEED_IDS.hal,
      role: 'role-manager',
      unmentioned: 'lead',
      consultable: false,
      canDelegate: true,
      notify: true,
    });
    const snapshot = await transport.invoke('get_snapshot', {});
    const otherRow = snapshot.channels
      .find((channel) => channel.id === other.id)
      ?.roles.find((row) => row.agentId === SEED_IDS.hal);
    expect(otherRow?.role).toBe('role-worker');

    const none = await transport.invoke('set_channel_role', {
      channelId: SEED_IDS.lobby,
      agentId: SEED_IDS.hal,
      role: null,
    });
    expect(none.roles.find((row) => row.agentId === SEED_IDS.hal)).toMatchObject({
      role: null,
      unmentioned: 'ignore',
      consultable: false,
      canDelegate: false,
      notify: false,
    });
    await expect(
      transport.invoke('set_channel_role', { channelId: SEED_IDS.lobby, agentId: SEED_IDS.hal, role: 'boss' }),
    ).rejects.toMatchObject({ code: 'validation' });
  });

  it('エージェントを作ると全チャンネルに既定の行ができ、消すと行も消える', async () => {
    const { transport } = await createHarness();
    const created = await transport.invoke('create_agent', { input: agentInput({ name: 'ニュー' }) });
    let snapshot = await transport.invoke('get_snapshot', {});
    expect(snapshot.channels.every((channel) => channel.roles.some((row) => row.agentId === created.id))).toBe(true);
    await transport.invoke('delete_agent', { id: created.id });
    snapshot = await transport.invoke('get_snapshot', {});
    expect(snapshot.channels.some((channel) => channel.roles.some((row) => row.agentId === created.id))).toBe(false);
  });

  it('新しいチャンネルは各メンバーのロビーの行を写す', async () => {
    const { transport } = await createHarness();
    const lobby = await transport.invoke('set_channel_role', {
      channelId: SEED_IDS.lobby,
      agentId: SEED_IDS.hal,
      role: 'role-manager',
    });
    const room = await transport.invoke('create_channel', { name: '別室', topic: '', icon: '', memberIds: [] });
    const byAgent = (rows: typeof lobby.roles) => [...rows].sort((a, b) => a.agentId.localeCompare(b.agentId));
    expect(byAgent(room.roles)).toEqual(byAgent(lobby.roles));
    expect(room.roles.find((row) => row.agentId === SEED_IDS.hal)?.role).toBe('role-manager');
  });

  it('新しく作った人は先頭タグで役割が決まり、スイッチはその役割の既定（下書きのスイッチは読まない）', async () => {
    const { transport } = await createHarness();
    const manager = await transport.invoke('create_agent', {
      input: agentInput({
        name: 'マオ新',
        tags: ['マネージャー'],
        unmentioned: 'ignore',
        consultable: true,
        canDelegate: false,
      }),
    });
    const free = await transport.invoke('create_agent', { input: agentInput({ name: 'ソラ新', tags: ['見習い'] }) });
    const snapshot = await transport.invoke('get_snapshot', {});
    for (const channel of snapshot.channels) {
      expect(channel.roles.find((row) => row.agentId === manager.id)).toEqual({
        agentId: manager.id,
        role: 'role-manager',
        unmentioned: 'lead',
        consultable: false,
        canDelegate: true,
        notify: true,
      });
      expect(channel.roles.find((row) => row.agentId === free.id)).toMatchObject({ role: null, unmentioned: 'ignore' });
    }
  });
});
