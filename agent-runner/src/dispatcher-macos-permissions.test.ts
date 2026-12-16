import { describe, expect, it } from 'vitest';
import { codexAdapter } from './backends/codex.ts';
import { museAdapter } from './backends/muse.ts';
import { pretendPlatform } from './backends/run.test-support.ts';
import { ALL, EXPERT, setup, settle } from './dispatcher-permissions.test-support.ts';
import type { Permissions } from './protocol.ts';

describe('Mac の Codex と Muse の個別設定（案C）', () => {
  pretendPlatform('darwin');
  const keys = Object.keys(ALL) as (keyof Permissions)[];
  const none = Object.fromEntries(keys.map((key) => [key, false])) as unknown as Permissions;

  it('Muse は明示的な全オフのまま会話を開始する', async () => {
    const descriptor = museAdapter.info();
    const { seen, run } = setup([descriptor]);
    run(descriptor.id, none, { explicitPermissions: keys });
    await settle();
    expect(seen.get(descriptor.id)?.permissions).toEqual(none);
  });

  it('Codex は外部読み取り以外を明示的にオフにしたまま会話を開始する（読み取り専用の経路）', async () => {
    const descriptor = codexAdapter.info();
    const { seen, run } = setup([descriptor]);
    run(descriptor.id, none, { explicitPermissions: keys.filter((key) => key !== 'readAnywhere') });
    await settle();
    expect(seen.get(descriptor.id)?.permissions).toEqual(none);
  });

  it('Codex は外部読み取りを明示的にオフにすると拒否する（コマンドを許せば外を読めるため。Windows と同じ）', async () => {
    const descriptor = codexAdapter.info();
    const { seen, events, run } = setup([descriptor]);
    run(descriptor.id, { ...EXPERT, readAnywhere: false }, { explicitPermissions: ['readAnywhere'] });
    await settle();
    expect(seen.size).toBe(0);
    const error = events.find((event) => event.type === 'error');
    expect(error?.code).toBe('unsupported_permission');
    expect(error?.message).toContain('readAnywhere');
  });

  it('Codex はコマンドを使わない役割でも、外部読み取りを明示的にオフにすると拒否する（案A）', async () => {
    const descriptor = codexAdapter.info();
    const { seen, events, run } = setup([descriptor]);
    run(descriptor.id, none, { explicitPermissions: keys });
    await settle();
    expect(seen.size).toBe(0);
    const error = events.find((event) => event.type === 'error');
    expect(error?.code).toBe('unsupported_permission');
    expect(error?.message).toContain('readAnywhere');
  });

  it('Codex にはコマンドを許した役割をそのまま渡し、Muse には書き込みとコマンドを渡さない', async () => {
    for (const adapter of [codexAdapter, museAdapter]) {
      const descriptor = adapter.info();
      const { seen, run } = setup([descriptor]);
      run(descriptor.id, EXPERT);
      await settle();
      expect(seen.get(descriptor.id)?.permissions).toEqual(
        adapter === codexAdapter ? EXPERT : { ...EXPERT, writeFiles: false, runCommands: false },
      );
    }
  });

  it('Codex はスキルを明示的にオフにしたコマンドありの依頼を拒否せず、コマンドと書き込みを外す', async () => {
    const descriptor = codexAdapter.info();
    const { seen, events, run } = setup([descriptor]);
    run(descriptor.id, { ...EXPERT, skills: false }, { explicitPermissions: ['skills'] });
    await settle();
    expect(events.filter((event) => event.type === 'error')).toEqual([]);
    expect(seen.get(descriptor.id)?.permissions).toEqual({
      ...EXPERT,
      skills: false,
      writeFiles: false,
      runCommands: false,
    });
  });
});
