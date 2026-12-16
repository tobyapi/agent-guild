import { pretendPlatform } from '../run.test-support.ts';
import bashOption from '../../../../contracts/behavior/windows-bash.json' with { type: 'json' };
import { claudeAdapter } from '../claude.ts';
import { enforceableRequest } from '../types.ts';
import { describe, expect, it } from 'vitest';
import { claudeOptions } from './options.ts';
import { isolatedToolOptions } from './tool-policy.ts';
import { request, run, WORKER } from './options.test-support.ts';

const commands = { ...WORKER, runCommands: true, readAnywhere: true };

describe('Windows の Bash の同意', () => {
  pretendPlatform('win32');
  const { key } = bashOption;
  it('スキル本文のシェル実行は、同意の有無にかかわらず通常実行と操作の確認で無効にする', () => {
    for (const options of [{}, { [key]: false }, { [key]: true }]) {
      const result = claudeOptions(request(commands, options), run('/data/a1/state/claude/guild-skills'));
      expect(result.skills).toBe('all');
      expect(result.settings).toMatchObject({ disableSkillShellExecution: true });
    }
    expect(isolatedToolOptions([]).settings).toMatchObject({ disableSkillShellExecution: true });
  });
  it('隔離なし実行への同意は既定でオフ。警告を表示する', () => {
    const spec = claudeAdapter.info().options.find((option) => option.key === key);
    expect(spec).toMatchObject({ type: bashOption.type, default: bashOption.default });
    expect(spec?.description).toContain('Windows');
    expect(claudeAdapter.info().leakRisks).toContainEqual(['runCommands']);
  });
  it('コマンドと読み取りの両方と明示的な同意を、道具一覧と canUseTool で確認する', async () => {
    const info = claudeAdapter.info();
    const ctx = { signal: new AbortController().signal, toolUseID: 'test', requestId: 'test' };
    for (const consent of [undefined, false, 'true', 1, true]) {
      for (const off of [null, 'readFiles', 'readAnywhere', 'runCommands'] as const) {
        const p = off === null ? commands : { ...commands, [off]: false };
        const input = request(p, { [key]: consent });
        const allowed = consent === true && off === null;
        const usable = enforceableRequest(input, info);
        expect(usable.permissions.runCommands).toBe(allowed);
        const options = claudeOptions(usable, run());
        expect(options.tools).toEqual(
          allowed ? expect.arrayContaining(['Bash']) : expect.not.arrayContaining(['Bash']),
        );
        expect(options.allowedTools).not.toContain('Bash');
        expect(options).not.toHaveProperty('sandbox');
        const check = options.canUseTool!;
        expect(await check('Bash', { command: 'git --version' }, ctx)).toMatchObject({
          behavior: allowed ? 'allow' : 'deny',
        });
        expect(await check('Bash', { dangerouslyDisableSandbox: true }, ctx)).toMatchObject({ behavior: 'deny' });
        expect(await check('PowerShell', {}, ctx)).toMatchObject({ behavior: 'deny' });
      }
    }
  });
});

describe.each(['linux', 'darwin'] as const)('%s の Claude', (platform) => {
  pretendPlatform(platform);
  it('Windows の同意を持ち込んでも sandbox は必須のまま', () => {
    const info = claudeAdapter.info();
    expect(info.options.some((o) => o.key === bashOption.key)).toBe(false);
    expect(info.leakRisks).not.toContainEqual(['runCommands']);
    const input = request(commands, { [bashOption.key]: true });
    const options = claudeOptions(enforceableRequest(input, info), run());
    expect(options.tools).toContain('Bash');
    expect(options.sandbox).toMatchObject({
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
    });
  });
});
