import { GLOBAL_INSTRUCTIONS_LIMIT } from '@/shared/lib/globalInstructions';
// 起動状態・スナップショット・プロフィール・バックエンドの再確認・再起動・リンクを開く。
import { isExternalUrl } from '@/shared/lib/links';
import { isAbsolutePath } from '@/shared/lib/paths';
import { checkMemberName } from '@/shared/lib/names';
import { DEFAULT_RUN_LIMITS } from '@/shared/types/domain';
import { runLimitsSchema } from '@/shared/types/schemas/system';
import { activeAgents, emitStateChanged, fail } from '../runtime';
import { RESTART_DELAY_MS } from './types';
import { MOCK_RETIRED_ROLE_TEXTS } from '../seedTemplates';
import { checkFrameId } from './frames';
import type { HandlerGroup } from './types';

type SystemCommands =
  | 'get_run_limits'
  | 'set_run_limits'
  | 'get_global_instructions'
  | 'set_global_instructions'
  | 'get_worktree_home'
  | 'set_worktree_home'
  | 'get_desktop_notifications'
  | 'set_desktop_notifications'
  | 'get_boot_status'
  | 'complete_setup'
  | 'set_language'
  | 'get_snapshot'
  | 'update_profile'
  | 'refresh_quotas'
  | 'install_backend_cli'
  | 'start_backend'
  | 'restart_app'
  | 'open_url'
  | 'open_local_path';

/** 「再確認」で probe してから結果が届くまでの間 */
const PROBE_MS = 800;

export const systemHandlers: HandlerGroup<SystemCommands> = {
  get_run_limits: (_args, runtime) => runtime.state.runLimits ?? DEFAULT_RUN_LIMITS,
  set_run_limits({ limits }, runtime) {
    for (const field of ['timeoutMinutes', 'maxConcurrentJobs'] as const) {
      if (runLimitsSchema[field](limits[field], field).length) fail('validation', 'Invalid run limit', field);
    }
    runtime.state.runLimits = { ...limits };
    runtime.conversation.refreshLimits();
    return null;
  },
  get_global_instructions: (_args, runtime) => runtime.state.globalInstructions ?? '',
  set_global_instructions({ instructions }, runtime) {
    if (instructions.length > GLOBAL_INSTRUCTIONS_LIMIT)
      fail('validation', 'Instructions are too long', 'instructions');
    runtime.state.globalInstructions = instructions;
    return null;
  },
  get_worktree_home: (_args, runtime) => ({
    path: runtime.state.worktreeHome ?? null,
    defaultPath: `${runtime.state.storage.dataDir}\\worktrees`,
  }),
  set_worktree_home({ path }, runtime) {
    const trimmed = path?.trim() ?? '';
    if (trimmed && !isAbsolutePath(trimmed)) fail('validation', 'Use an absolute path', 'path');
    runtime.state.worktreeHome = trimmed || null;
    return null;
  },
  get_desktop_notifications: () => false,
  set_desktop_notifications() {
    fail('unavailable', 'デスクトップ通知はデスクトップアプリで利用してください');
  },
  get_boot_status: (_args, runtime) => runtime.state.boot,

  complete_setup(_args, runtime) {
    runtime.state.boot = { ...runtime.state.boot, needsSetup: false };
    return null;
  },

  set_language({ language }, runtime) {
    runtime.state.boot = { ...runtime.state.boot, language };
    return null;
  },

  get_snapshot: (_args, { state, conversation }) => ({
    guild: state.guild,
    me: state.me,
    agents: state.agents,
    channels: state.channels,
    backends: state.backends,
    templates: state.templates,
    retiredRoleTexts: MOCK_RETIRED_ROLE_TEXTS,
    frames: state.frames,
    runtime: state.runtime,
    activity: conversation.activityState(),
    quotas: state.quotas,
  }),

  update_profile({ profile }, runtime) {
    const problem = checkMemberName(
      profile.name,
      activeAgents(runtime).map((agent) => agent.name),
    );
    if (problem !== null) fail('validation', problem, 'name');
    runtime.state.me = { ...profile, name: profile.name.trim(), frame: checkFrameId(profile.frame) };
    emitStateChanged(runtime);
    return runtime.state.me;
  },

  /** モックでは読み取った時刻だけを新しくする */
  refresh_quotas(_args, runtime) {
    const now = runtime.env.now();
    runtime.state.quotas = runtime.state.quotas.map((reading) => ({ ...reading, observedAt: now }));
    emitStateChanged(runtime);
    return null;
  },

  install_backend_cli({ backendId }, runtime) {
    const target = runtime.state.backends.find((backend) => backend.id === backendId);
    if (!target?.setup.install) fail('validation', 'セットアップの対象が不正です');
    return new Promise<null>((resolve) => {
      runtime.env.schedule(PROBE_MS, () => {
        runtime.state.backends = runtime.state.backends.map((backend) =>
          backend.id === backendId && backend.status === 'unavailable'
            ? { ...backend, status: 'needs_auth', statusMessage: 'ブラウザーでログインしてください。' }
            : backend,
        );
        emitStateChanged(runtime);
        resolve(null);
      });
    });
  },

  start_backend({ backendId }, runtime) {
    const target = runtime.state.backends.find((backend) => backend.id === backendId);
    if (!target) fail('not_found', 'バックエンドが見つかりません');
    if (!target.setup.start) fail('validation', `${target.label} はアプリから起動できません`);
    return new Promise<null>((resolve) => {
      runtime.env.schedule(PROBE_MS, () => {
        runtime.state.backends = runtime.state.backends.map((backend) =>
          backend.id === backendId
            ? { ...backend, status: 'ready', statusMessage: 'この PC のモデルを使います。' }
            : backend,
        );
        emitStateChanged(runtime);
        resolve(null);
      });
    });
  },

  restart_app(_args, runtime) {
    runtime.env.schedule(RESTART_DELAY_MS, runtime.env.restart);
    return null;
  },

  open_local_path() {
    fail('unavailable', 'ローカルのリンクはデスクトップアプリで開けます');
  },
  open_url({ url }, runtime) {
    if (!isExternalUrl(url.trim())) fail('validation', '開けるのは http と https のリンクだけです', 'url');
    runtime.env.openUrl(url.trim());
    return null;
  },
};
