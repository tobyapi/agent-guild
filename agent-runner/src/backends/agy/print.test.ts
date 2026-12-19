// agy の print モードの読み取り（偽の agy を node で動かす。本物の agy・モデルは呼ばない）。
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { trackSpawns, useTempRoot } from '../acp/acp.test-support.ts';
import { runContext } from '../run.test-support.ts';
import { runAgyPrint, type AgyPrint } from './print.ts';

const closures = vi.hoisted(() => [] as Promise<void>[]);
vi.mock('node:child_process', async (importOriginal) =>
  trackSpawns(await importOriginal<typeof import('node:child_process')>(), closures),
);
const root = useTempRoot(closures);

/** 偽の agy。標準入力の発言を読み、mode に応じた stream-json を出す */
const FAKE_AGY = String.raw`
const mode = process.argv[2];
let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  const said = JSON.parse(input.trim()).message.content;
  const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
  const step = (s) => send({ event: 'step_update', step_update: { conversation_id: 'c', ...s } });
  send({ event: 'init', conversation_id: 'c', init: { model: 'm', agent: mode === 'noagent' ? 'default' : 'guild-chat', tools: ['run_command'] } });
  if (mode === 'silent') process.exit(3);
  if (mode === 'tool') step({ step_index: 1, state: 'ACTIVE', step_type: 'tool', tool_name: 'run_command' });
  if (mode === 'search') step({ step_index: 1, state: 'ACTIVE', step_type: 'tool', tool_name: 'search_web', tool_info: { name: 'search_web', parameters: { query: 'acp' } } });
  if (mode === 'task') step({ step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'manage_task' });
  if (mode === 'read') {
    step({ step_index: 1, state: 'ACTIVE', step_type: 'tool', tool_name: 'read_file', tool_info: { name: 'read_file', parameters: { Path: process.argv[3] } } });
    step({ step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'read_file' });
  }
  if (mode === 'readbare') step({ step_index: 1, state: 'ACTIVE', step_type: 'tool', tool_name: 'read_file' });
  if (mode === 'readodd') step({ step_index: 1, state: 'ACTIVE', step_type: 'tool', tool_name: 'read_file', tool_info: { parameters: { Path: 1 } } });
  if (mode === 'secret') process.stdout.write('leak ' + process.env.GEMINI_API_KEY + '\n');
  if (mode === 'hang') return setTimeout(() => {}, 60000);
  if (mode === 'error') { send({ event: 'result', result: { status: 'ERROR', error: 'unknown model gemini-x' } }); process.exit(1); }
  step({ step_index: 2, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'こん' });
  send({ event: 'result', result: { status: 'SUCCESS', response: 'こんにちは ' + said + '\n', usage: { input_tokens: 10, output_tokens: 2 } } });
});
`;

const SECRET = 'SYNTH-KEY-123';
async function spec(
  mode: string,
  allowedTools = ['manage_task'],
  { path = '', readRoots = [] as string[] } = {},
): Promise<AgyPrint> {
  return {
    command: process.execPath,
    args: [await root.script(FAKE_AGY), mode, path],
    env: { PATH: process.env.PATH ?? '', GEMINI_API_KEY: SECRET },
    cwd: root.path,
    prompt: 'やあ',
    model: 'gemini-4-neon',
    allowedTools,
    readRoots,
    secrets: [SECRET],
  };
}
const READ = ['manage_task', 'read_file'];
const context = () => runContext(AbortSignal.timeout(10_000));

describe('agy の print モード', () => {
  it('発言を標準入力に渡し、結果の本文と使用量を返す', async () => {
    const run = context();
    expect(await runAgyPrint(await spec('ok'), run)).toBe('こんにちは やあ');
    expect(run.onUsage).toHaveBeenCalledWith({ model: 'gemini-4-neon' });
    expect(run.onUsage).toHaveBeenCalledWith({ model: 'gemini-4-neon', inputTokens: 10, outputTokens: 2 });
    expect(run.onActivity).toHaveBeenCalled();
  });

  it('渡した Web 検索は通し、経過を知らせる。agy 自身のやること一覧も通す', async () => {
    const run = context();
    expect(await runAgyPrint(await spec('search', ['manage_task', 'search_web']), run)).toContain('こんにちは');
    expect(run.onActivity).toHaveBeenCalledWith(expect.stringContaining('acp'));
    expect(await runAgyPrint(await spec('task'), context())).toContain('こんにちは');
  });

  it('渡していない道具を呼んだら止める（Web 検索も、許していなければ止める）', async () => {
    await expect(runAgyPrint(await spec('tool'), context())).rejects.toMatchObject({ code: 'unsupported_permission' });
    await expect(runAgyPrint(await spec('search'), context())).rejects.toMatchObject({
      code: 'unsupported_permission',
    });
  });

  describe('ファイルを読む道具（agy の設定に加えて、アプリでも読む場所を確かめる）', () => {
    /** 作業場所（中に note.md と .env）と、その外の偽ファイル */
    async function places(): Promise<{ workspace: string; outside: string }> {
      const workspace = await realpath(await mkdtemp(join(root.path, 'ws-')));
      await writeFile(join(workspace, 'note.md'), 'note');
      await writeFile(join(workspace, '.env'), 'X=1');
      const outside = join(dirname(workspace), 'outside.txt');
      await writeFile(outside, 'secret');
      return { workspace, outside };
    }

    it('作業場所の中は、絶対パスでも相対パスでも通し、経過を知らせる', async () => {
      const { workspace } = await places();
      const run = context();
      const inside = { path: join(workspace, 'note.md'), readRoots: [workspace] };
      expect(await runAgyPrint(await spec('read', READ, inside), run)).toContain('こんにちは');
      expect(run.onActivity).toHaveBeenCalledWith(expect.stringContaining('note.md'));
      const relative = { path: 'note.md', readRoots: [workspace] };
      expect(await runAgyPrint(await spec('read', READ, relative), context())).toContain('こんにちは');
    });

    it('作業場所の外・外へ抜ける相対パス・秘密の名前・UNC は止める', async () => {
      const { workspace, outside } = await places();
      const paths = [outside, join('..', 'outside.txt'), join(workspace, '.env'), '\\\\server\\share\\a.txt'];
      for (const path of paths) {
        const reading = runAgyPrint(await spec('read', READ, { path, readRoots: [workspace] }), context());
        await expect(reading).rejects.toMatchObject({ code: 'unsupported_permission' });
      }
    });

    it('場所の引数が分からない・読んでよいフォルダがない・読む道具を渡していないときも止める', async () => {
      const { workspace } = await places();
      const roots = { readRoots: [workspace] };
      await expect(runAgyPrint(await spec('readbare', READ, roots), context())).rejects.toMatchObject({
        code: 'unsupported_permission',
      });
      await expect(runAgyPrint(await spec('readodd', READ, roots), context())).rejects.toMatchObject({
        code: 'unsupported_permission',
      });
      const path = join(workspace, 'note.md');
      await expect(runAgyPrint(await spec('read', READ, { path }), context())).rejects.toMatchObject({
        code: 'unsupported_permission',
      });
      await expect(runAgyPrint(await spec('read', undefined, { path, ...roots }), context())).rejects.toMatchObject({
        code: 'unsupported_permission',
      });
    });
  });

  it('専用エージェントが使われていなければ止める', async () => {
    await expect(runAgyPrint(await spec('noagent'), context())).rejects.toMatchObject({
      code: 'unsupported_permission',
    });
  });

  it('出力に秘密の値が出たら止める', async () => {
    await expect(runAgyPrint(await spec('secret'), context())).rejects.toMatchObject({ code: 'internal' });
  });

  it('失敗の結果は分類して返し、結果なしで終わったら失敗にする', async () => {
    await expect(runAgyPrint(await spec('error'), context())).rejects.toMatchObject({ code: 'model_not_found' });
    await expect(runAgyPrint(await spec('silent'), context())).rejects.toThrow(/3/);
  });

  it('中断されたら子プロセスを止める', async () => {
    const controller = new AbortController();
    const running = runAgyPrint(await spec('hang'), runContext(controller.signal));
    setTimeout(() => controller.abort(), 300);
    await expect(running).rejects.toMatchObject({ code: 'cancelled' });
  });
});
