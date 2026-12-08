import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { readSkill } from '../api/skills.ts';
import { writeMacFile } from '../api/write.ts';
import { BackendError, type RunRequest, type RunContext } from '../types.ts';
import { blockedNotice, operationOf } from './check.ts';
import type { Judge } from './judge.ts';

export function writeTool(
  request: RunRequest,
  signal: AbortSignal,
  judge: Judge | null,
  onPost: (notice: string) => void,
) {
  return tool(
    'write_file',
    'Write UTF-8 text without reading or returning existing file contents.',
    { path: z.string(), content: z.string() },
    async ({ path, content }) => {
      try {
        const operation = operationOf('Write', { file_path: path, content }, request.workspace);
        if (judge && operation) {
          const verdict = await judge(operation);
          if (!verdict.allow) {
            const notice = blockedNotice(operation, verdict);
            onPost(notice);
            throw new BackendError('unsupported_permission', notice);
          }
        }
        return { content: [{ type: 'text', text: await writeMacFile(request, path, content, signal) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof BackendError ? error.message : 'File write failed.' }],
        };
      }
    },
  );
}

export function readSkillTool(request: RunRequest, signal: AbortSignal, observed: RunContext['onSkillRead']) {
  return tool(
    'read_skill',
    'Read a registered skill by name, or its asset by relative path.',
    { name: z.string(), path: z.string().optional() },
    async (args) => {
      try {
        signal.throwIfAborted();
        if (!request.permissions.skills) throw new BackendError('unsupported_permission', 'Skills are disabled.');
        const text = await readSkill(request, JSON.stringify(args), signal);
        signal.throwIfAborted();
        if (args.path === undefined) observed?.(args.name);
        return { content: [{ type: 'text', text }] };
      } catch {
        return { isError: true, content: [{ type: 'text', text: 'Skill unavailable.' }] };
      }
    },
  );
}
