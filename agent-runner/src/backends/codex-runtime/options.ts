// run 要求 → Codex SDK の設定（Codex の config の上書きとスレッドのオプション）と、守れない権限の判定。
// 権限の判断は Windows で実際に確かめた Codex の sandbox の挙動に基づく（workspace-write は作業場所の外への書き込みを
// 拒否する。ただし既定では一時フォルダにも書けるので除外する）。書き込みを許していなくても workspace-write にする
// （作業場所の MEMORY.md はいつでも書けるようにし、ほかのファイルを書かないことはエージェントがルールを守ることに任せる）。
// 作業場所の外への書き込み（writeAnywhere）は sandbox を外して行う（danger-full-access）。外すとネットワークも止められない。

import type { CodexOptions, Input, ThreadOptions } from '@openai/codex-sdk';
import { SECRET_ENV_GLOBS } from '../agent-env.ts';
import {
  ACCESS_PROGRAM_OPTION,
  EFFORT_OPTION,
  type PermissionKey,
  type PermissionRule,
  type Permissions,
} from '../../protocol.ts';
import {
  brokenRule,
  declaredRules,
  EMPTY_CATALOG,
  optionChoice,
  type ExplainedRule,
  type ModelCatalog,
  type RunRequest,
} from '../types.ts';
import { CODEX_ACCESS_PROGRAMS, CODEX_EFFORTS, defaultEffortOf } from './models.ts';
import { t } from './texts/index.ts';

type CodexAccessProgram = (typeof CODEX_ACCESS_PROGRAMS)[number];

/** developer_instructions はコマンドライン引数で渡るので、Windows のコマンドラインの上限（32767 文字）に収める */
export const MAX_SYSTEM_PROMPT_LENGTH = 24_000;

/** 通常の会話で利用者の設定から有効にしてはならない、外部権限を持ちうる機能。 */
export const DISABLED_USER_FEATURES = {
  apps: false,
  plugins: false,
  multi_agent: false,
  multi_agent_v2: false,
  browser_use: false,
  computer_use: false,
  in_app_browser: false,
} as const;

export function codexConfig(
  request: RunRequest,
  platform: NodeJS.Platform = process.platform,
): NonNullable<CodexOptions['config']> {
  return {
    // 専用 CODEX_HOME でも Windows の隔離を明示する。未選択だと workspace-write が read-only に縮退する。
    ...(platform === 'win32' ? { windows: { sandbox: 'mxc' } } : {}),
    // Mac の SDK 経路（コマンドを許した Codex）でも、認証は一時 CODEX_HOME の auth.json に置く（キーチェーンに保存させない。
    // app-server 経路の macos-config.ts の appServerArgs と同じ）
    ...(platform === 'darwin' ? { cli_auth_credentials_store: 'file' } : {}),
    // 人格は developer メッセージとして渡す（Codex SDK にシステムプロンプトの引数はない）
    developer_instructions: request.systemPrompt,
    // 作業場所の AGENTS.md は読まない（エージェントが書き換えて次の実行に影響させないため）
    project_doc_max_bytes: 0,
    // CODEX_HOME の隔離に加えて、利用者の Apps・plugins と外部操作の入口を明示的に切る
    features: { ...DISABLED_USER_FEATURES },
    // 書き込みは作業場所だけ（既定では TMPDIR と /tmp にも書ける）
    sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true },
    // コマンドには秘密らしい環境変数を渡さない（Codex 自身は認証に使うので、Codex のプロセスには渡す）
    shell_environment_policy: { exclude: [...SECRET_ENV_GLOBS] },
  };
}

/**
 * readableDirs は渡さない: Codex の additionalDirectories は workspace-write で「書ける」場所になってしまい、
 * 一方で読み取りは sandbox がどこでも許すので、渡さなくても読める。
 * モデルと推論の深さは、選んでいなければモデルの一覧（catalog）の既定を明示して渡す（Codex の config.toml の既定は使わない）
 */
export function threadOptions(request: RunRequest, catalog: ModelCatalog = EMPTY_CATALOG): ThreadOptions {
  const { permissions } = request;
  const model = request.model || catalog.defaultModel;
  const fallbackEffort = { [EFFORT_OPTION]: defaultEffortOf(catalog, model) };
  return {
    workingDirectory: request.workspace,
    skipGitRepoCheck: true,
    sandboxMode: sandboxModeOf(permissions),
    approvalPolicy: 'never',
    webSearchMode: permissions.webSearch ? 'live' : 'disabled',
    // Codex に Web 閲覧の専用ツールはなく、ページの取得はネットワーク越しのコマンドで行う（webFetch のときだけ開く）
    networkAccessEnabled: permissions.webFetch,
    model: model || undefined,
    modelReasoningEffort:
      optionChoice(request.options, EFFORT_OPTION, CODEX_EFFORTS) ??
      optionChoice(fallbackEffort, EFFORT_OPTION, CODEX_EFFORTS),
  };
}

/**
 * このターンの利用枠（Codex の Cyber のアクセスプログラム。SDK の TurnOptions.cyberAccessProgram）。
 * 枠はモデルの一覧（catalog）で選んだモデルが受け付けるものだけ渡す（受け付けない枠はサーバーが 403 で拒否する）。
 * 選んでいなければ渡さない（サーバーの既定）。ただし standard を受け付けないモデル（daybreak_blue 専用など）で
 * 枠が1つだけなら、その枠を明示する。一覧に無いモデル・枠を申告しないモデル（Muse など）には渡さない
 */
export function accessProgramOf(
  request: RunRequest,
  catalog: ModelCatalog = EMPTY_CATALOG,
): CodexAccessProgram | undefined {
  const model = request.model || catalog.defaultModel;
  const allowed = catalog.models.find((spec) => spec.id === model)?.accessPrograms ?? [];
  const usable = CODEX_ACCESS_PROGRAMS.filter((program) => allowed.includes(program));
  const chosen = optionChoice(request.options, ACCESS_PROGRAM_OPTION, usable);
  if (chosen !== undefined) return chosen;
  return !usable.includes('standard') && usable.length === 1 ? usable[0] : undefined;
}

/** 本文と添付画像（発言の順）。Codex は画像をファイルのまま読む（sandbox の読み取りの制限とは関係ない） */
export function threadInput(request: RunRequest): Input {
  if (request.images.length === 0) return request.prompt;
  const images = request.images.map(({ path }) => ({ type: 'local_image' as const, path }));
  return [{ type: 'text', text: request.prompt }, ...images];
}

/**
 * 作業場所の中は workspace-write、作業場所の外にも書くなら sandbox を外す。書き込みを許していなくても workspace-write にする:
 * 作業場所の MEMORY.md はいつでも書けるようにしたいが、sandbox は1ファイルに絞れないので、ほかのファイルを書かないことは
 * エージェントがルール（プロンプト）を守ることに任せる
 */
function sandboxModeOf(permissions: Permissions): ThreadOptions['sandboxMode'] {
  return permissions.writeFiles && permissions.writeAnywhere ? 'danger-full-access' : 'workspace-write';
}

/**
 * 守れない権限の組み合わせ（下の unenforceableReason を参照）。書き込みを許すなら、コマンドの実行も許す必要がある。
 * 作業場所の外への書き込みは sandbox を外すので、ネットワーク（webFetch）も止められない。
 */
const rules = (): readonly ExplainedRule[] => [
  // 理由は画面に出るので、使うときの言語で作る
  { when: 'writeFiles', requires: ['runCommands'], reason: t('ruleWrite') },
  { when: 'writeAnywhere', requires: ['writeFiles', 'webFetch'], reason: t('ruleWriteAnywhere') },
];

/** 申告する権限の規則（BackendInfo.permissionRules） */
export const PERMISSION_RULES: readonly PermissionRule[] = declaredRules(rules());

/**
 * 持ち出しの危険がある組（BackendInfo.leakRisks）。sandbox はどこでも読めて、コマンドの実行は止められないので、
 * Web 閲覧（sandbox のネットワークを開ける）を許すだけで、ファイルを読んで外へ送れる
 */
export const LEAK_RISKS: readonly (readonly PermissionKey[])[] = [['webFetch']];

/**
 * 役割で許可していなくても止められない操作（BackendInfo.unrestricted）。Codex は作業にシェルを使い、sandbox は作業場所への
 * 書き込みを許す（MEMORY.md のため）。読み取り先は、macOS・Linux と Windows の elevated 版の隔離でしか絞れない
 * （Windows の標準の隔離では「Restricted read-only access requires the elevated Windows sandbox backend」で拒否される）
 * ので、絞らない。外への書き込みとネットワークは sandbox が止める
 */
const requiredPermissionErrors = [
  ['readFiles', 'cannotStopReads'],
  ['skills', 'cannotStopSkills'],
] as const;

export const REQUIRED_PERMISSIONS: readonly PermissionKey[] = requiredPermissionErrors.map(([key]) => key);

export const UNRESTRICTED: readonly PermissionKey[] = ['readAnywhere', 'writeFiles', 'runCommands'];

/**
 * Codex で守れない権限の組み合わせなら、その理由。Codex は作業にシェルを使うので、コマンドの実行そのものは止められない。
 * 書き込みを許していないときも、MEMORY.md のために作業場所へは書ける（ほかのファイルを書かないのはエージェントに任せる）。
 */
export function unenforceableReason(permissions: Permissions): string | null {
  const denied = requiredPermissionErrors.find(([key]) => !permissions[key]);
  if (denied) return t(denied[1]);
  return brokenRule(rules(), permissions)?.reason ?? null;
}
