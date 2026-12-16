// Claude の Bash を囲う sandbox の組み立て（Claude Code の sandbox に任せる設定）。
import { describe, expect, it } from 'vitest';
import type { Permissions } from '../../protocol.ts';
import { bashSupported, claudeSandbox, deniedEnvVars, offersBash, sandboxSettings, withDeniedEnv } from './sandbox.ts';

const COMMANDS: Permissions = {
  webSearch: false,
  webFetch: false,
  readFiles: true,
  readAnywhere: false,
  writeFiles: true,
  writeAnywhere: false,
  runCommands: true,
  skills: false,
};
const request = (permissions: Permissions) => ({ permissions, workspace: '/w', readableDirs: ['/peer'] });

describe('Bash を渡す条件', () => {
  it('sandbox が動くのは macOS と Linux（Windows ネイティブは非対応）', () => {
    expect(bashSupported('darwin')).toBe(true);
    expect(bashSupported('linux')).toBe(true);
    expect(bashSupported('win32')).toBe(false);
  });

  it('コマンドと読み取りの両方を許したときだけ', () => {
    expect(offersBash(COMMANDS, 'linux')).toBe(true);
    expect(offersBash({ ...COMMANDS, runCommands: false }, 'linux')).toBe(false);
    expect(offersBash({ ...COMMANDS, readFiles: false }, 'linux')).toBe(false);
    expect(offersBash(COMMANDS, 'win32')).toBe(false);
  });
});

describe('claudeSandbox', () => {
  it('Bash を渡さないなら付けない', () => {
    expect(claudeSandbox(request({ ...COMMANDS, runCommands: false }), {}, 'linux')).toBeUndefined();
    expect(claudeSandbox(request(COMMANDS), {}, 'win32')).toBeUndefined();
  });

  it('作業場所の外への書き込みを許していても、コマンドの書ける場所は広げない', () => {
    const sandbox = claudeSandbox(request({ ...COMMANDS, writeAnywhere: true }), {}, 'linux')!;
    expect(sandbox.filesystem).not.toHaveProperty('allowWrite');
    expect(sandbox.filesystem?.denyWrite).toEqual(['/peer']);
  });
});

describe('環境変数', () => {
  it('Claude の認証の変数と、秘密らしい名前の変数を消す（PATH などは残す）', () => {
    const names = deniedEnvVars({
      PATH: '/bin',
      GITHUB_TOKEN: 'x',
      ANTHROPIC_BASE_URL: 'u',
      AWS_SECRET_ACCESS_KEY: 'y',
    });
    expect(names).toEqual(
      expect.arrayContaining([
        'ANTHROPIC_API_KEY',
        'ANTHROPIC_AUTH_TOKEN',
        'CLAUDE_CODE_OAUTH_TOKEN',
        'GITHUB_TOKEN',
        'AWS_SECRET_ACCESS_KEY',
      ]),
    );
    expect(names).not.toContain('PATH');
    expect(names).not.toContain('ANTHROPIC_BASE_URL');
  });

  it('認証の環境を足したあとに選び直しても、ほかの設定は変えない', () => {
    const sandbox = claudeSandbox(request(COMMANDS), {}, 'linux')!;
    const updated = withDeniedEnv(sandbox, { MY_SERVICE_API_KEY: 'k', HOME: '/h' });
    expect(updated.filesystem).toEqual(sandbox.filesystem);
    expect(updated.allowUnsandboxedCommands).toBe(false);
    const names = updated.credentials?.envVars?.map((entry) => (entry as { name: string }).name);
    expect(names).toContain('MY_SERVICE_API_KEY');
    expect(names).not.toContain('HOME');
  });
});

describe('sandboxSettings', () => {
  it('作業場所の外を読ませない役割だけ、読み取りを作業場所に絞る設定を足す（既存の設定は残す）', () => {
    expect(sandboxSettings(COMMANDS, { autoMemoryEnabled: false }, 'darwin')).toEqual({
      autoMemoryEnabled: false,
      permissions: { blockReadsOutsideWorkingDirectories: true },
    });
    expect(sandboxSettings({ ...COMMANDS, readAnywhere: true }, undefined, 'darwin')).toBeUndefined();
    expect(sandboxSettings({ ...COMMANDS, runCommands: false }, undefined, 'darwin')).toBeUndefined();
  });
});
