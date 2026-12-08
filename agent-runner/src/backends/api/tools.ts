import { BackendError, type RunContext, type RunRequest } from '../types.ts';
import { object } from './json.ts';
import { readLocal } from './read.ts';
import { readSkill } from './skills.ts';
import { macToolSandboxReady, writeMacFile } from './write.ts';
import { runRoleCommand } from '../command-sandbox/role-command.ts';
import { selectedSearch } from './search-provider.ts';
import { searchWeb } from './web-search.ts';
import { fetchURL } from './fetch-url.ts';

export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}
export interface Call {
  id: string;
  name: string;
  args: string;
  wireId?: string;
}
const fields: Record<string, string[]> = {
  read_file: ['path'],
  read_skill: ['name'],
  fetch_url: ['url'],
  search_web: ['query'],
  post: ['text'],
  write_file: ['path', 'content'],
  run_command: ['command'],
};
function tool(name: string): Tool {
  const required = fields[name]!;
  const allowed = name === 'read_skill' ? [...required, 'path'] : required;
  return {
    name,
    description: name === 'run_command' ? 'Run a single macOS shell command without network access.' : name,
    parameters: {
      type: 'object',
      properties: Object.fromEntries(allowed.map((key) => [key, { type: 'string' }])),
      required,
      additionalProperties: false,
    },
  };
}
export function tools(request: RunRequest): Tool[] {
  const p = request.permissions;
  return [
    ...(p.readFiles ? [tool('read_file')] : []),
    ...(p.writeFiles && macToolSandboxReady() ? [tool('write_file')] : []),
    ...(p.runCommands && macToolSandboxReady() ? [tool('run_command')] : []),
    ...(p.skills ? [tool('read_skill')] : []),
    ...(selectedSearch(request) ? [tool('search_web')] : []),
    ...(p.webFetch ? [tool('fetch_url')] : []),
    tool('post'),
  ];
}
/** Validate the complete batch before any effects. Execution rechecks grants as well. */
export function validateCall(request: RunRequest, call: Call): Record<string, string> {
  if (!tools(request).some((tool) => tool.name === call.name))
    throw new BackendError('unsupported_permission', 'API tool is not permitted.');
  if (!call.id || call.id.length > 256 || call.args.length > 32768)
    throw new BackendError('bad_request', 'Invalid API tool call.');
  let args: unknown;
  try {
    args = JSON.parse(call.args);
  } catch {
    throw new BackendError('bad_request', 'Invalid API tool arguments.');
  }
  const required = fields[call.name]!;
  const allowed = call.name === 'read_skill' ? [...required, 'path'] : required;
  if (
    !object(args) ||
    required.some((key) => typeof args[key] !== 'string') ||
    Object.entries(args).some(([key, value]) => !allowed.includes(key) || typeof value !== 'string')
  )
    throw new BackendError('bad_request', 'Invalid API tool arguments.');
  return args as Record<string, string>;
}
export async function execute(request: RunRequest, context: RunContext, call: Call): Promise<string> {
  context.signal.throwIfAborted();
  const args = validateCall(request, call);
  if (call.name === 'post') {
    context.onPost(args.text!);
    return 'posted';
  }
  if (call.name === 'read_skill') {
    const result = await readSkill(request, call.args, context.signal);
    context.signal.throwIfAborted();
    if (args.path === undefined) context.onSkillRead?.(args.name!, `backend:${call.id}`);
    return result;
  }
  if (call.name === 'search_web') return searchWeb(request, args.query, context.signal);
  if (call.name === 'write_file') return writeMacFile(request, args.path!, args.content!, context.signal);
  if (call.name === 'run_command')
    return runRoleCommand(request, args.command!, { signal: context.signal, timeoutMs: 30_000, outputLimit: 32768 });
  if (call.name === 'read_file')
    return `<untrusted_file>\n${await readLocal(request, args.path!, context.signal)}\n</untrusted_file>`;
  return `<untrusted_web>\n${await fetchURL(args.url!, context.signal)}\n</untrusted_web>`;
}
