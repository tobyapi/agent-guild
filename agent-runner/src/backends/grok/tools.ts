import type { RunContext, RunRequest } from '../types.ts';
import type { Item } from './response.ts';
import { tools as appTools, execute as executeApp } from '../api/tools.ts';

export function tools(request: RunRequest): Item[] {
  const { webSearch, webFetch } = request.permissions;
  return [
    ...(webSearch && webFetch ? [{ type: 'web_search' }, { type: 'x_search' }] : []),
    ...appTools(request).map((tool) => ({ type: 'function', ...tool })),
  ];
}

export function execute(
  request: RunRequest,
  context: RunContext,
  name: string,
  raw: string,
  id?: string,
): Promise<string> {
  const observed =
    id === undefined ? { ...context, onSkillRead: (skill: string | null) => context.onSkillRead?.(skill) } : context;
  return executeApp(request, observed, { id: id ?? 'grok', name, args: raw });
}
