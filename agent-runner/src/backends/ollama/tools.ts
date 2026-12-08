import { searchWeb } from '../api/web-search.ts';
import { selectedSearch } from '../api/search-provider.ts';
import { runRoleCommand } from '../command-sandbox/role-command.ts';
import { fetchURL } from '../api/fetch-url.ts';
import { readSkill } from '../api/skills.ts';
import { executeFile } from './tool-files.ts';
export { sandboxProcess } from './subprocess.ts';
export { sandbox, seatbeltProfile, type Prepared } from './sandbox.ts';
import { canIsolate, canRunCommands, canUseFileTools, type Prepared } from './sandbox.ts';
import { windowsCommand } from './windows-command.ts';
// Codex の default-deny / 固定 sandbox-exec パス / 子プロセス継承を参考に独自実装。
// 出典と制約: docs/ollama-tools.md（Codex のコード・ポリシーは転載していない）。
import { resolve, join } from 'node:path';
import { isJsonObject, type JsonObject } from '../../line-parser.ts';
import { BackendError, type RunRequest, type RunContext } from '../types.ts';

import { OUTPUT_LIMIT } from './limits.ts';
export { OUTPUT_LIMIT, TOOL_LIMIT } from './limits.ts';
const names = [
  'read_file',
  'list_files',
  'write_file',
  'run_command',
  'fetch_url',
  'search_web',
  'read_skill',
  'post',
] as const;
type ToolName = (typeof names)[number];

export function toolNames(request: RunRequest): ToolName[] {
  const p = request.permissions;
  const mac = process.platform === 'darwin';
  const commands = p.runCommands && (mac || p.readFiles) && canRunCommands();
  const files = canUseFileTools();
  return names.filter((name) => {
    if (name === 'post') return true;
    if (name === 'read_skill') return p.skills;
    if (name === 'search_web') return Boolean(selectedSearch(request));
    if (name === 'fetch_url') return mac && p.webFetch;
    if (name === 'run_command') return commands;
    if (mac) return files && (name === 'write_file' ? p.writeFiles : p.readFiles);
    return files && (name !== 'list_files' || p.readFiles);
  });
}

const toolFields: Record<ToolName, string[]> = {
  post: ['text'],
  read_skill: ['name'],
  fetch_url: ['url'],
  search_web: ['query'],
  run_command: ['command'],
  read_file: ['path'],
  list_files: ['path'],
  write_file: ['path', 'content'],
};

export function toolDefinitions(request: RunRequest): JsonObject[] {
  return toolNames(request).map((name) => {
    const properties: JsonObject = Object.fromEntries(toolFields[name].map((key) => [key, { type: 'string' }]));
    const required = Object.keys(properties);
    if (name === 'read_skill' && process.platform === 'darwin')
      properties.path = { type: 'string', description: 'Optional relative skill asset path' };
    return {
      type: 'function',
      function: {
        name,
        description:
          name === 'write_file' && process.platform !== 'darwin'
            ? 'Write UTF-8 text; parent must exist. Without writeFiles only workspace/MEMORY.md is allowed.'
            : name === 'read_file' && !request.permissions.readFiles
              ? 'Read workspace/MEMORY.md only.'
              : name === 'run_command' && !canIsolate()
                ? 'Run one Windows PowerShell command in the workspace. No network; writes only inside the workspace.'
                : name.replaceAll('_', ' '),
        parameters: { type: 'object', properties, required, additionalProperties: false },
      },
    };
  });
}

export function assertToolPermission(request: RunRequest, name: string, args: unknown): void {
  if (request.options.enableTools !== true || !toolNames(request).includes(name as ToolName))
    throw new BackendError('unsupported_permission', `${name} は許可されていません`);
  if (!isJsonObject(args)) throw new BackendError('bad_request', '道具の引数が不正です');
  if (['read_file', 'write_file'].includes(name)) {
    const memory =
      typeof args.path === 'string' && resolve(request.workspace, args.path) === join(request.workspace, 'MEMORY.md');
    if (!(name === 'write_file' ? request.permissions.writeFiles : request.permissions.readFiles) && !memory)
      throw new BackendError('unsupported_permission', 'このファイル操作は許可されていません');
  }
}

export async function executeTool(
  request: RunRequest,
  name: string,
  args: unknown,
  signal: AbortSignal,
  prepared: Prepared,
  context?: RunContext,
): Promise<string> {
  signal.throwIfAborted();
  assertToolPermission(request, name, args);
  if (!isJsonObject(args)) throw new BackendError('bad_request', '道具の引数が不正です');
  if (name === 'search_web') return searchWeb(request, args.query, signal);
  if (name === 'post') return postResult(args, context);
  if (name === 'read_skill') return skillResult(request, args, signal, context);
  if (name === 'fetch_url') {
    return fetchPage(args.url, signal);
  }
  const value = toolValue(name, args);
  if (name === 'run_command') {
    if (process.platform !== 'darwin') return windowsCommand(request, value, signal);
    return runRoleCommand(request, value, { signal, timeoutMs: 30000, outputLimit: OUTPUT_LIMIT });
  }
  return executeFile(request, name, args, value, signal, prepared);
}

async function fetchPage(url: unknown, signal: AbortSignal): Promise<string> {
  if (typeof url !== 'string' || url.length > 8192) throw new BackendError('bad_request', 'Invalid URL.');
  return '<untrusted_web>\n' + (await fetchURL(url, signal)).slice(0, OUTPUT_LIMIT) + '\n</untrusted_web>';
}

function postResult(args: JsonObject, context?: RunContext): string {
  if (!context || typeof args.text !== 'string' || !args.text.trim() || Buffer.byteLength(args.text) > OUTPUT_LIMIT)
    throw new BackendError('bad_request', '投稿内容が不正です');
  context.onPost(args.text);
  return '投稿しました';
}

async function skillResult(
  request: RunRequest,
  args: JsonObject,
  signal: AbortSignal,
  context?: RunContext,
): Promise<string> {
  if (process.platform === 'darwin' && args.path)
    return readSkill(request, JSON.stringify({ name: args.name, path: args.path }), signal);
  const skill = request.skills.find((skill) => skill.name === args.name);
  if (!skill) throw new BackendError('bad_request', '指定されたスキルがありません');
  context?.onSkillRead?.(skill.name);
  return skill.body;
}

function toolValue(name: string, args: JsonObject): string {
  const key = name === 'run_command' ? 'command' : 'path';
  const value = args[key];
  if (typeof value !== 'string' || !value) {
    const message =
      key === 'command'
        ? 'command が空です。実行するコマンドを command に入れて、もう一度 run_command を呼んでください'
        : `path が空です。対象のファイルのパスを path に入れて、もう一度 ${name} を呼んでください`;
    throw new BackendError('bad_request', message);
  }
  if (value.length > OUTPUT_LIMIT) throw new BackendError('bad_request', `${key} が長すぎます`);
  if (value.includes('\0')) throw new BackendError('bad_request', `${key} に使えない文字が含まれています`);
  return value;
}
