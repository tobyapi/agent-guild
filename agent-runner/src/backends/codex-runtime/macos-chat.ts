import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { object } from '../api/json.ts';
import { macToolSandboxReady } from '../api/write.ts';
import { t } from './texts/index.ts';
import { withPathDirs } from '../executables.ts';
import { BackendError, type BackendDescriptor, type RunContext, type RunRequest } from '../types.ts';
import type { CodexProvider } from '../codex-runtime.ts';
import type { CodexExecutable } from './executable.ts';
import { withIsolatedCodexHome } from './home.ts';
import { appServerArgs, incompatible, verifiedVersion, writeChatCatalog } from './macos-config.ts';
import { AppServer } from './macos-rpc.ts';
import { finishChat, startChat } from './macos-turn.ts';
import { accessProgramOf, threadOptions } from './options.ts';

export function macChatPermissions(nativeSearch: boolean): Partial<BackendDescriptor> {
  if (process.platform !== 'darwin') return {};
  const isolated = macToolSandboxReady();
  return {
    capabilities: {
      readFiles: true,
      readAnywhere: true,
      writeFiles: isolated,
      writeAnywhere: isolated,
      runCommands: isolated,
      skills: true,
      webSearch: true,
      webFetch: true,
    },
    requiredPermissions: [],
    unrestricted: [],
    permissionRules: [
      { when: 'readAnywhere', requires: ['readFiles'] },
      { when: 'writeAnywhere', requires: ['writeFiles'] },
      ...(nativeSearch ? [{ when: 'webSearch' as const, requires: ['webFetch' as const] }] : []),
    ],
    leakRisks: [
      ['readFiles', 'webFetch'],
      ['readFiles', 'webSearch'],
    ],
  };
}

async function initialize(server: AppServer, env: NodeJS.ProcessEnv, provider: CodexProvider) {
  const init = await server.request('initialize', {
    clientInfo: { name: 'agent_guild', version: '1' },
    capabilities: { experimentalApi: true },
  });
  if (
    typeof init.userAgent !== 'string' ||
    !verifiedVersion(/^agent_guild\/(\S+) /.exec(init.userAgent)?.[1] ?? '') ||
    init.platformOs !== 'macos' ||
    init.codexHome !== env.CODEX_HOME
  )
    throw incompatible();
  server.send({ method: 'initialized', params: {} });
  if (provider.home === 'per-run') await authenticate(server, env);
}

async function authenticate(server: AppServer, env: NodeJS.ProcessEnv) {
  const key = env.OPENAI_API_KEY || env.CODEX_API_KEY;
  if (key) {
    const login = await server.request('account/login/start', { type: 'apiKey', apiKey: key });
    if (login.type !== 'apiKey') throw incompatible();
  }
  const state = await server.request('account/read', { refreshToken: false });
  if (state.requiresOpenaiAuth && !object(state.account)) throw new BackendError('auth', t('needsLogin'));
}

export async function runMacChat(
  request: RunRequest,
  context: RunContext,
  provider: CodexProvider,
  exe: CodexExecutable,
) {
  await mkdir(request.stateDir, { recursive: true, mode: 0o700 });
  const options = threadOptions(request, provider.catalog);
  return withIsolatedCodexHome(
    provider.env,
    async (isolated) => {
      context.signal.throwIfAborted();
      const cwd = join(isolated.CODEX_HOME, 'chat');
      await mkdir(cwd);
      // Keep project files, user-installed tools and user config outside the CLI's discovery roots.
      const env = {
        ...isolated,
        ...withPathDirs(exe.pathDirs, isolated),
        HOME: isolated.CODEX_HOME,
        XDG_CONFIG_HOME: isolated.CODEX_HOME,
        CODEX_HOME: isolated.CODEX_HOME,
      };
      const model = await writeChatCatalog(cwd, exe.path, options.model, env, context.signal);
      const server = new AppServer(exe.path, appServerArgs(cwd, request, provider), cwd, env);
      context.signal.addEventListener('abort', server.stop, { once: true });
      try {
        context.signal.throwIfAborted();
        await initialize(server, env, provider);
        const threadId = await startChat(server, cwd, model, request, provider);
        context.signal.throwIfAborted();
        context.onUsage({ model });
        context.onSkillRead?.(null);
        const input = [
          { type: 'text', text: request.prompt, text_elements: [] },
          ...request.images.map((image) => ({ type: 'localImage', path: image.path })),
        ];
        const turn = await server.request('turn/start', {
          threadId,
          input,
          environments: [],
          effort: options.modelReasoningEffort,
          cyberAccessProgram: accessProgramOf(request, provider.catalog),
        });
        if (!object(turn.turn) || typeof turn.turn.id !== 'string') throw incompatible();
        return await finishChat(server, threadId, turn.turn.id, request, context, provider);
      } finally {
        context.signal.removeEventListener('abort', server.stop);
        await server.close();
        context.signal.throwIfAborted();
      }
    },
    { root: request.stateDir, desktopAuth: provider.home === 'per-run' && !provider.env.CODEX_API_KEY?.trim() },
  );
}
