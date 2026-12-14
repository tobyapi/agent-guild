import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ollamaAdapter } from '../ollama.ts';
import { parseAction } from './actions.ts';
import { REAL_MACOS, pretendMacOS, runContext, runRequest } from '../run.test-support.ts';
import { localHttp } from './http.ts';
import { fileTool } from './files.ts';
vi.mock('./http.ts', () => ({ localHttp: vi.fn() }));
const http = vi.mocked(localHttp);
const response = (body: object) => http.mockResolvedValueOnce({ status: 200, text: JSON.stringify(body) });
const action = (body: object) => response({ message: { content: JSON.stringify(body) } });
let root: string;
beforeEach(async () => {
  http.mockReset();
  root = await realpath(await mkdtemp(join(tmpdir(), 'ollama-merge-')));
  await mkdir(join(root, 'work'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
const request = () => ({
  ...runRequest('ollama'),
  workspace: join(root, 'work'),
  stateDir: join(root, 'state'),
  options: { enableTools: true },
});
const startJson = () => response({ models: [{ model: 'deepseek', capabilities: ['completion'] }] });

it('opt-in前のJSON操作は実行せず、形式制約も渡さない', async () => {
  startJson();
  action({ type: 'tool', tool: 'write_file', path: 'bad', content: 'bad' });
  await ollamaAdapter.run({ ...request(), options: {} }, runContext());
  expect(await readdir(join(root, 'work'))).toEqual([]);
  expect(JSON.parse(http.mock.calls[1]?.[2] ?? '{}')).not.toHaveProperty('format');
});

// コマンドを使う分岐（macOS）。確認で止まるので実行には進まず、ほかの OS でも同じ分岐を通す
it.skipIf(REAL_MACOS)('MEMORY例外をリンク先の別ファイルの書き換えに使えない', async () => {
  const req = request();
  req.permissions.writeFiles = false;
  await writeFile(join(req.workspace, 'keep'), 'keep');
  await symlink(join(req.workspace, 'keep'), join(req.workspace, 'MEMORY.md'));
  await expect(fileTool(req, 'write_file', 'MEMORY.md', 'bad', new AbortController().signal)).rejects.toHaveProperty(
    'code',
    'unsupported_permission',
  );
  expect(await readFile(join(req.workspace, 'keep'), 'utf8')).toBe('keep');
});

it('ネイティブ経路でもスキル参照と途中投稿を提供する', async () => {
  response({ models: [{ model: 'native', capabilities: ['completion', 'tools'] }] });
  response({ capabilities: ['completion', 'tools'] });
  response({
    message: {
      tool_calls: [
        { function: { name: 'read_skill', arguments: { name: 'example' } } },
        { function: { name: 'post', arguments: { text: '途中です' } } },
      ],
    },
  });
  response({ message: { content: '完了' } });
  const context = runContext();
  await expect(
    ollamaAdapter.run(
      { ...request(), skills: [{ name: 'example', description: '例', body: 'CODE-7319', dir: null, files: [] }] },
      context,
    ),
  ).resolves.toBe('完了');
  expect(context.onPost).toHaveBeenCalledWith('途中です');
  expect(http.mock.calls[3]?.[2]).toContain('CODE-7319');
});

describe('macOS のスキル参照', () => {
  pretendMacOS();
  it('JSON経路でスキル本文と付属ファイルを読み、再読と権限のない取得を拒否する', async () => {
    const req = {
      ...request(),
      skills: [
        {
          name: 'example',
          description: '例',
          body: 'SKILL-BODY-7319',
          dir: null,
          files: [{ path: 'data.txt', content: 'ATTACHMENT-7319' }],
        },
      ],
    };
    req.permissions.readFiles = false;
    const skill = { type: 'tool', tool: 'read_skill', name: 'example' };
    const asset = { ...skill, path: 'data.txt' };
    startJson();
    action(skill);
    http.mockImplementationOnce(async (_path, _signal, body) => {
      // Check during the run, before any cleanup could remove a skill directory.
      expect(await readdir(req.stateDir)).toEqual(['ollama-actions.jsonl']);
      expect(body).toContain('SKILL-BODY-7319');
      return { status: 200, text: JSON.stringify({ message: { content: JSON.stringify(asset) } }) };
    });
    action(asset);
    action({ type: 'final', text: '参照済み' });

    await expect(ollamaAdapter.run(req, runContext())).resolves.toBe('参照済み');
    const latestResult = (call: number) => {
      const history = (JSON.parse(http.mock.calls[call]?.[2] ?? '{}') as { messages: { content: string }[] }).messages;
      return history.at(-1)?.content;
    };
    expect(latestResult(3)).toContain('<untrusted_skill>\nATTACHMENT-7319\n</untrusted_skill>');
    expect(latestResult(4)).toContain('同じ操作は 2 回目で成功済みです');
    expect(latestResult(4)).not.toContain('ATTACHMENT-7319');
    expect(latestResult(4)).not.toContain('write_file');
    expect(await readdir(req.stateDir)).toEqual(['ollama-actions.jsonl']);

    http.mockReset();
    startJson();
    action(asset);
    const denied = { ...req, permissions: { ...req.permissions, skills: false } };
    await expect(ollamaAdapter.run(denied, runContext())).rejects.toMatchObject({
      code: 'unsupported_permission',
      message: 'read_skill は許可されていません',
    });
    expect(http).toHaveBeenCalledTimes(2);
  });
});

it.skipIf(REAL_MACOS)('thinking 対応モデルで自動選択したJSON操作から実ファイルを保存できる', async () => {
  response({ models: [{ model: 'deepseek', capabilities: ['completion', 'tools', 'thinking'] }] });
  response({ capabilities: ['completion', 'tools', 'thinking'] });
  action({ type: 'tool', tool: 'write_file', path: 'forced-json', content: 'verified' });
  action({ type: 'final', text: '完了' });
  const req = request();
  await ollamaAdapter.run(req, runContext());
  const body: unknown = JSON.parse(http.mock.calls[2]?.[2] ?? '{}');
  expect(body).toHaveProperty('format');
  expect(body).not.toHaveProperty('tools');
  expect(await readFile(join(req.workspace, 'forced-json'), 'utf8')).toBe('verified');
});

it('JSONの前後に文章が付いた返答は既存パーサーで操作として読まない', () => {
  const text = '要求です: {"type":"tool","tool":"read_file"} 完了しました';
  expect(parseAction(text)).toEqual({ type: 'final', text });
});
