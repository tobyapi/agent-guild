import { pretendPlatform } from '../run.test-support.ts';
import bashOption from '../../../../contracts/behavior/windows-bash.json' with { type: 'json' };
import { claudeAdapter } from '../claude.ts';
import { enforceableRequest } from '../types.ts';
import { describe, expect, it, vi } from 'vitest';
import type { Permissions } from '../../protocol.ts';
import type { RunRequest } from '../types.ts';
import { claudeOptions, toolsFor, type ClaudeRun } from './options.ts';
import { POST_TOOL } from './post.ts';
import { isolatedToolOptions } from './tool-policy.ts';

const WORKER: Permissions = {
  webSearch: true,
  webFetch: true,
  readFiles: true,
  readAnywhere: false,
  writeFiles: true,
  writeAnywhere: false,
  runCommands: false,
  skills: true,
};
const EXPERT: Permissions = { ...WORKER, writeFiles: false };

const request = (permissions: Permissions, options: Record<string, unknown> = {}, model = ''): RunRequest => ({
  type: 'run',
  id: 'j1',
  backend: 'claude',
  dataRoot: '/data',
  workspace: '/data/a1/work',
  stateDir: '/data/a1/state/claude',
  readableDirs: ['/data/a0/work'],
  systemPrompt: 'あなたはハルです',
  prompt: 'こんにちは',
  intent: '',
  model,
  permissions,
  skills: [],
  images: [],
  options,
});

const run = (pluginDir: string | null = null): ClaudeRun => ({
  abortController: new AbortController(),
  pluginDir,
  onPost: vi.fn(),
  onUsage: vi.fn(),
  executable: 'C:\\Users\\me\\.local\\bin\\claude.exe',
});

describe('toolsFor', () => {
  pretendPlatform('linux');
  it('権限ごとに使える組み込みツールを決め、Bash はコマンドと読み取りを許した役割にだけ渡す', () => {
    expect(toolsFor(WORKER)).toEqual(['WebSearch', 'WebFetch', 'Read', 'Glob', 'Grep', 'Write', 'Edit', 'Skill']);
    expect(toolsFor(EXPERT)).toEqual(['WebSearch', 'WebFetch', 'Read', 'Glob', 'Grep', 'Skill', 'Write', 'Edit']);
    expect(
      toolsFor({ ...EXPERT, readFiles: false, readAnywhere: false, skills: false }),
      'MEMORY.md のための読み書き',
    ).toEqual(['WebSearch', 'WebFetch', 'Read', 'Write', 'Edit']);
    expect(toolsFor({ ...WORKER, runCommands: true })).toContain('Bash');
    expect(toolsFor({ ...WORKER, writeAnywhere: true, runCommands: true })).toContain('Bash');
    expect(toolsFor({ ...WORKER, runCommands: true, readFiles: false })).not.toContain('Bash');
  });
});

describe('toolsFor（Windows）', () => {
  pretendPlatform('win32');
  const commands = { ...WORKER, runCommands: true, readAnywhere: true };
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
    const input = request({ ...WORKER, runCommands: true, readAnywhere: true }, { [bashOption.key]: true });
    const options = claudeOptions(enforceableRequest(input, info), run());
    expect(options.tools).toContain('Bash');
    expect(options.sandbox).toMatchObject({
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
    });
  });
});

describe('claudeOptions の sandbox', () => {
  pretendPlatform('linux');
  const COMMANDS: Permissions = { ...WORKER, runCommands: true };

  it('Bash を渡すときは、囲いが使えなければ止め、囲いの外では動かさない', () => {
    const options = claudeOptions(request(COMMANDS), run());
    expect(options.tools).toContain('Bash');
    expect(options.allowedTools).not.toContain('Bash');
    expect(options.sandbox).toMatchObject({
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      autoAllowBashIfSandboxed: false,
      excludedCommands: [],
    });
  });

  it('Bash を渡さないときは sandbox を付けない', () => {
    expect(claudeOptions(request(WORKER), run())).not.toHaveProperty('sandbox');
  });

  it('書き込みは作業場所だけ（readableDirs は書かせない。書き込みオフなら作業場所も）', () => {
    expect(claudeOptions(request(COMMANDS), run()).sandbox?.filesystem?.denyWrite).toEqual(['/data/a0/work']);
    expect(claudeOptions(request({ ...COMMANDS, writeFiles: false }), run()).sandbox?.filesystem?.denyWrite).toEqual([
      '/data/a0/work',
      '/data/a1/work',
    ]);
  });

  it('Claude の設定・認証と秘密の場所は読ませず、秘密らしい環境変数は消す', () => {
    const sandbox = claudeOptions(request(COMMANDS), run()).sandbox!;
    expect(sandbox.filesystem?.denyRead?.some((path) => path.endsWith('.claude'))).toBe(true);
    expect(sandbox.filesystem?.denyRead?.some((path) => path.endsWith('.claude.json'))).toBe(true);
    expect(sandbox.filesystem?.denyRead?.some((path) => path.endsWith('.ssh'))).toBe(true);
    const names = sandbox.credentials?.envVars?.map((entry) => (entry as { name: string }).name) ?? [];
    expect(names).toEqual(expect.arrayContaining(['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']));
  });

  it('通信は Web 閲覧の許可に合わせる（オフなら許可リストを空にして必ず拒否）', () => {
    expect(claudeOptions(request({ ...COMMANDS, webFetch: false }), run()).sandbox?.network).toEqual({
      allowedDomains: [],
      strictAllowlist: true,
    });
    expect(claudeOptions(request(COMMANDS), run()).sandbox?.network).toEqual({});
  });

  it('作業場所の外を読ませない役割では、コマンドの読み取りも作業場所に絞る', () => {
    const settings = claudeOptions(request(COMMANDS), run()).settings;
    expect(settings).toMatchObject({ permissions: { blockReadsOutsideWorkingDirectories: true } });
    expect(claudeOptions(request({ ...COMMANDS, readAnywhere: true }), run()).settings).toBeUndefined();
  });
});

describe('claudeOptions', () => {
  pretendPlatform('linux');
  it('作業場所の設定は読ませず、スキルはプラグインで渡し、ファイル操作は canUseTool に任せ、途中の投稿ツールは確認なしで許す', () => {
    const options = claudeOptions(request(WORKER), run('/data/a1/state/claude/guild-skills'));
    expect(options).toMatchObject({
      pathToClaudeCodeExecutable: 'C:\\Users\\me\\.local\\bin\\claude.exe',
      cwd: '/data/a1/work',
      additionalDirectories: ['/data/a0/work'],
      model: 'sonnet',
      systemPrompt: 'あなたはハルです',
      settingSources: [],
      plugins: [{ type: 'local', path: '/data/a1/state/claude/guild-skills' }],
      skills: 'all',
      permissionMode: 'default',
      persistSession: false,
    });
    expect(options, '最大ターン数が空欄（既定）なら上限なし').not.toHaveProperty('maxTurns');
    // 操作の確認をする（既定）ので、Web ページを開くことは canUseTool を通す
    expect(options.allowedTools).toEqual(['WebSearch', POST_TOOL]);
    const unchecked = claudeOptions(request(WORKER, { operationCheck: false }), run());
    expect(unchecked.allowedTools).toEqual(['WebSearch', 'WebFetch', POST_TOOL]);
    expect(options.mcpServers?.guild).toMatchObject({ type: 'sdk', name: 'guild' });
    expect(options.canUseTool).toBeTypeOf('function');
  });

  it('スキル権限がなければプラグインも skills も渡さない', () => {
    const options = claudeOptions(request({ ...EXPERT, skills: false }, {}, 'opus'), run());
    expect(options).not.toHaveProperty('skills');
    expect(options.plugins).toEqual([]);
    expect(options.model).toBe('opus');
  });

  it('読み取り権限がなければ readableDirs を渡さない', () => {
    const options = claudeOptions(request({ ...EXPERT, readFiles: false }), run());
    expect(options.additionalDirectories).toEqual([]);
  });

  it('options は maxTurns（正の整数）と effort（Claude Code の深さ）を使う', () => {
    expect(claudeOptions(request(WORKER, { maxTurns: 5 }), run()).maxTurns).toBe(5);
    expect(claudeOptions(request(WORKER, { maxTurns: 30 }), run()).maxTurns, '30 を入れた人は 30 で止まる').toBe(30);
    const invalid = claudeOptions(request(WORKER, { maxTurns: -1, effort: 'max' }), run());
    expect(invalid.effort).toBe('max');
    for (const maxTurns of [-1, 0, 2.5, '', '10', null, true]) {
      const options = claudeOptions(request(WORKER, { maxTurns }), run());
      expect(options, `不正な値（${String(maxTurns)}）は上限なし`).not.toHaveProperty('maxTurns');
    }
    expect(claudeOptions(request(WORKER, { effort: 'ultra' }), run()).effort, '知らない深さは渡さない').toBeUndefined();
    expect(claudeOptions(request(WORKER), run()).effort, '選ばなければ Claude Code の既定').toBeUndefined();
  });
});
