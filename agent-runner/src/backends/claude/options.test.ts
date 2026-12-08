import { pretendPlatform } from '../run.test-support.ts';
import { describe, expect, it, vi } from 'vitest';
import type { Permissions } from '../../protocol.ts';
import type { RunRequest } from '../types.ts';
import { claudeOptions, toolsFor, type ClaudeRun } from './options.ts';
import { POST_TOOL } from './post.ts';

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
  it('権限ごとに使える組み込みツールを決め、認証環境を継ぐ Bash は渡さない', () => {
    expect(toolsFor(WORKER)).toEqual(['WebSearch', 'WebFetch', 'Read', 'Glob', 'Grep', 'Write', 'Edit', 'Skill']);
    expect(toolsFor(EXPERT)).toEqual(['WebSearch', 'WebFetch', 'Read', 'Glob', 'Grep', 'Skill', 'Write', 'Edit']);
    expect(
      toolsFor({ ...EXPERT, readFiles: false, readAnywhere: false, skills: false }),
      'MEMORY.md のための読み書き',
    ).toEqual(['WebSearch', 'WebFetch', 'Read', 'Write', 'Edit']);
    // コマンド権限が広い作業者も、コマンドは別の隔離された guild 道具を使う
    expect(toolsFor({ ...WORKER, writeAnywhere: true, runCommands: true })).not.toContain('Bash');
    expect(toolsFor({ ...WORKER, runCommands: true })).not.toContain('Bash');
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
