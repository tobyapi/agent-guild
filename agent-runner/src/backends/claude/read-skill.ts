import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { readSkill } from '../api/skills.ts';
import { BackendError, type RunRequest, type RunContext } from '../types.ts';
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
