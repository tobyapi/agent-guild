import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { object } from '../api/json.ts';
import { t } from './texts/index.ts';
import { t as runnerText } from '../../texts/index.ts';
import { withPathDirs } from '../executables.ts';
import { BackendError, type BackendDescriptor, type RunContext, type RunRequest } from '../types.ts';
import type { CodexProvider } from '../codex-runtime.ts';
import type { CodexExecutable } from './executable.ts';
import { withIsolatedCodexHome } from './home.ts';
import { appServerArgs, incompatible, verifiedVersion, writeChatCatalog } from './macos-config.ts';
import { AppServer } from './macos-rpc.ts';
import { finishChat, startChat } from './macos-turn.ts';
import { accessProgramOf, threadOptions } from './options.ts';

/**
 * Mac の app-server 経路（runMacChat）の権限。読み取り専用: 書き込み・コマンド・作業場所の外への書き込みは出さない。
 * ファイルの読み取りはアプリの道具（read_file など）が読み取り範囲と秘密の場所の除外を検査する。
 * Muse はこれだけを使う。Codex は macCodexPermissions（コマンドを許したときだけ SDK 経路）を使う。
 */
export function macChatPermissions(nativeSearch: boolean): Partial<BackendDescriptor> {
  if (process.platform !== 'darwin') return {};
  return {
    capabilities: {
      readFiles: true,
      readAnywhere: true,
      writeFiles: false,
      writeAnywhere: false,
      runCommands: false,
      skills: true,
      webSearch: true,
      webFetch: true,
    },
    requiredPermissions: [],
    unrestricted: [],
    permissionRules: [
      { when: 'readAnywhere', requires: ['readFiles'] },
      ...(nativeSearch ? [{ when: 'webSearch' as const, requires: ['webFetch' as const] }] : []),
    ],
    leakRisks: [
      ['readFiles', 'webFetch'],
      ['readFiles', 'webSearch'],
    ],
  };
}

/**
 * Mac の Codex の権限（案C）。コマンドか書き込みを許したリクエストだけ Windows・Linux と同じ SDK 経路で動き
 * （codex-runtime.ts の usesMacChat）、それ以外は app-server 経路の読み取り専用で動く。申告はバックエンドで1つなので、
 * 両方の経路を合わせて表す:
 * - コマンドは、読み取り・書き込み・スキルも許したときだけ使う（SDK 経路はこれらを止められない。options.ts の
 *   unenforceableReason）。どれかがオフならコマンドを外し、読み取り専用の経路で動かす（拒否はしない）。
 * - 書き込みはコマンドなしでは使わない（app-server 経路には書く道具がない。Windows の ruleWrite と同じ規則）。
 * - 作業場所の外への書き込み（sandbox を外す danger-full-access）は、この版の Mac では出さない。SDK 経路は
 *   workspace-write まで（渡っていれば macCodexUnenforceable で拒否）。
 * - コマンドは作業場所の外も秘密の場所も読めるので、外部読み取りを止められない操作（unrestricted）として申告する。
 *   申告は経路を問わないので、コマンドを許していないエージェントでも、外部読み取りを明示的にオフにすると起動を拒む。
 * - コマンドと Web 閲覧を両方許すと、読んだものを外へ送れる（leakRisks）。
 */
export function macCodexPermissions(): Partial<BackendDescriptor> {
  if (process.platform !== 'darwin') return {};
  return {
    capabilities: {
      readFiles: true,
      readAnywhere: true,
      writeFiles: true,
      writeAnywhere: false,
      runCommands: true,
      skills: true,
      webSearch: true,
      webFetch: true,
    },
    requiredPermissions: [],
    unrestricted: ['readAnywhere'],
    permissionRules: [
      { when: 'readAnywhere', requires: ['readFiles'] },
      { when: 'webSearch', requires: ['webFetch'] },
      { when: 'runCommands', requires: ['readFiles', 'writeFiles', 'skills'] },
      { when: 'writeFiles', requires: ['runCommands'] },
    ],
    leakRisks: [
      ['readFiles', 'webFetch'],
      ['readFiles', 'webSearch'],
      ['runCommands', 'webFetch'],
    ],
  };
}

/**
 * app-server 経路は読み取り専用なので、書き込み・コマンドが渡っていれば守れない（その理由）。
 * Dispatcher が申告で絞ったあとは来ないが、アダプタを直接呼ばれたときの備えとして実行前に拒否する。
 */
export function macChatUnenforceable(request: RunRequest): string | null {
  const keys = (['writeFiles', 'writeAnywhere', 'runCommands'] as const).filter((key) => request.permissions[key]);
  return keys.length > 0 ? runnerText('permissionDenials', { permissions: keys.join(', ') }) : null;
}

/**
 * Mac の SDK 経路で守らない権限（その理由）。この版では作業場所の外への書き込み（danger-full-access）を出さない。
 * Dispatcher が申告（macCodexPermissions の writeAnywhere: false）で絞ったあとは来ないが、実行前の備えとして拒否する。
 */
export function macCodexUnenforceable(request: RunRequest): string | null {
  return request.permissions.writeAnywhere ? runnerText('permissionDenials', { permissions: 'writeAnywhere' }) : null;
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
        // 会話の cwd も CLI の一時ホームにする（作業場所の AGENTS.md などを CLI に見つけさせない。ファイルはアプリの道具で読む）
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
