// agy（Antigravity CLI）を起動するための設定: 実行ファイルの場所・一時 HOME・環境変数・引数・専用エージェントの定義。
// 会話は print モード（agy --print。入出力は stream-json）で行う。実機（v1.5.27）で確かめたところ、専用エージェント
// （--agent）の人格と道具の一覧は print モードでは効くが、ACP（agy acp）では効かず既定のエージェントのまま動いた。
// 利用者の ~/.gemini は使わず、実行ごとに一時 HOME を作る（会話の記録・キャッシュを残さない）。
// print モードは --gemini-dir を受け付けない（v1.5.27 で確認）ので、本物の HOME は渡さない（macOS のログインは keychain.ts）。

import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, win32 } from 'node:path';
import { findInDirs, overridePath, pathDirs } from '../executables.ts';
import { keychainUserEnv } from './keychain.ts';

/** 実行ファイルの指定（テスト・利用者の上書き用） */
export const AGY_PATH_ENV = 'GUILD_AGY_PATH';
/** API キーの環境変数（Gemini API キー。設定画面で保存したものを優先する） */
export const AGY_KEY_ENV = 'GEMINI_API_KEY';
/** 専用エージェントの名前 */
export const AGY_AGENT = 'guild-chat';
/** agy 自身の作業用の道具（やることの一覧）。専用エージェントの道具を空にしても残る。ファイルにも外にも触れない */
export const AGY_BUILTIN_TOOLS: readonly string[] = ['manage_task'];
/** Web 検索の道具（役割が Web 検索を許したときだけ専用エージェントに渡す） */
export const AGY_SEARCH_TOOL = 'search_web';
/**
 * ファイルを読む道具（役割がファイルの読み取りを許したときだけ渡す）。agy 1.5.x で読むだけの道具はこれだけ
 * （list_dir・grep_search・find_by_name は「廃止・効かない」扱い: google-antigravity/antigravity-cli#1525）
 */
export const AGY_READ_TOOL = 'read_file';

/** 公式のインストーラーが入れる場所（Windows は %LOCALAPPDATA%\agy\bin、ほかは ~/.local/bin） */
function installDirs(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  if (platform !== 'win32') return [join(homedir(), '.local', 'bin')];
  const local = env.LOCALAPPDATA?.trim() || join(homedir(), 'AppData', 'Local');
  return [win32.join(local, 'agy', 'bin')];
}

/** agy を探す: GUILD_AGY_PATH → PATH → 公式のインストール先。見つからなければ null */
export function findAgy(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const override = overridePath(env[AGY_PATH_ENV]);
  if (override !== undefined) return override;
  const names = platform === 'win32' ? ['agy.exe'] : ['agy'];
  return findInDirs([...pathDirs(env), ...installDirs(env, platform)], names);
}

/** 1回の実行のための場所（利用者の ~/.gemini は使わない） */
export interface AgyHome {
  home: string;
  /** agy の設定の置き場所（~/.gemini/antigravity-cli） */
  settingsDir: string;
  /** 専用エージェントの定義の置き場所（~/.gemini/config/agents） */
  agentsDir: string;
  tmp: string;
  /** agy を動かす空のフォルダ（作業フォルダの AGENTS.md などを指示として読ませない） */
  work: string;
}

export function agyHome(home: string): AgyHome {
  const gemini = join(home, '.gemini');
  return {
    home,
    settingsDir: join(gemini, 'antigravity-cli'),
    agentsDir: join(gemini, 'config', 'agents'),
    tmp: join(home, 'tmp'),
    work: join(home, 'work'),
  };
}

/** 何も書かない出力先 */
const nullDevice = (platform: NodeJS.Platform): string => (platform === 'win32' ? 'NUL' : '/dev/null');

function checkedModel(model: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(model)) throw new Error(`invalid agy model: ${model}`);
  return model;
}

/** 作業場所に足すフォルダ。絶対パスだけ（- で始まる値を引数として読ませない） */
function checkedDir(dir: string): string {
  if (!isAbsolute(dir) || dir.startsWith('-') || /[\0\r\n]/.test(dir)) throw new Error(`invalid agy workspace: ${dir}`);
  return dir;
}

/**
 * 会話（print モード）の引数。発言は標準入力に stream-json で渡す（コマンドラインの長さの上限に触れない）。
 * readDirs は読ませるフォルダ。起動するフォルダ（cwd）ではなく --add-dir で作業場所に足す
 * （agy は起動したフォルダと親の AGENTS.md・GEMINI.md を指示として読むため。cwd は空のまま）
 */
export function agyPrintArgs(
  model: string,
  platform: NodeJS.Platform = process.platform,
  readDirs: readonly string[] = [],
): string[] {
  return [
    ...readDirs.flatMap((dir) => ['--add-dir', checkedDir(dir)]),
    '--agent',
    AGY_AGENT,
    '--model',
    checkedModel(model),
    '--output-format',
    'stream-json',
    '--input-format',
    'stream-json',
    // 会話の文面が / で始まっても、agy のスラッシュコマンドやスキルとして展開させない
    '--disable-slash-commands',
    '--log-file',
    nullDevice(platform),
  ];
}

/** ログインの状態とモデルの一覧を聞くための ACP の引数（会話には使わない） */
export function agyAcpArgs(platform: NodeJS.Platform = process.platform): string[] {
  return ['acp', '--disable-telemetry', '--log-file', nullDevice(platform)];
}

/**
 * agy に渡す環境変数。利用者の環境は継がず、必要なものだけ（キーはこの子プロセスだけに渡す）。
 * Windows の Google ログインは資格情報マネージャーにあり、一時 HOME でも読める（実機で確認）。
 * macOS はキーチェーンにあり、keychain.ts のリンクで読ませる（キーは渡さない）
 */
export function agyEnv(
  paths: AgyHome,
  key: string | null,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const common = { NO_COLOR: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true', ...(key ? { [AGY_KEY_ENV]: key } : {}) };
  if (platform !== 'win32')
    return {
      ...common,
      HOME: paths.home,
      PATH: '/usr/bin:/bin',
      TMPDIR: paths.tmp + '/',
      LANG: 'en_US.UTF-8',
      SHELL: '/bin/sh',
      ...keychainUserEnv(platform, key, env),
    };
  const root = env.SystemRoot?.trim() || env.windir?.trim() || 'C:\\Windows';
  return {
    ...common,
    USERPROFILE: paths.home,
    HOME: paths.home,
    APPDATA: win32.join(paths.home, 'AppData', 'Roaming'),
    LOCALAPPDATA: win32.join(paths.home, 'AppData', 'Local'),
    TEMP: paths.tmp,
    TMP: paths.tmp,
    // SystemRoot がないと Windows の通信（Winsock）と暗号の部品が動かない
    SystemRoot: root,
    windir: root,
    SystemDrive: env.SystemDrive?.trim() || 'C:',
    ComSpec: win32.join(root, 'System32', 'cmd.exe'),
    PATHEXT: '.COM;.EXE;.BAT;.CMD',
    PATH: [win32.join(root, 'System32'), root].join(';'),
  };
}

/** 専用エージェントの定義。本文はエージェントの人格（システムプロンプト）。tools に挙げた道具だけを渡す */
export function agentDefinition(systemPrompt: string, tools: readonly string[]): string {
  if (tools.some((tool) => !/^[a-z][a-z0-9_]{0,63}$/.test(tool))) throw new Error('invalid agy tool name');
  return [
    '---',
    `name: ${AGY_AGENT}`,
    'description: AI Guild chat agent.',
    'mainAgent: true',
    'subagent: false',
    tools.length === 0 ? 'tools: []' : 'tools:',
    ...tools.map((tool) => `  - ${tool}`),
    '---',
    systemPrompt,
    '',
  ].join('\n');
}

export interface AgyProfile {
  systemPrompt: string;
  /** 専用エージェントに渡す道具（空なら会話だけ） */
  tools: readonly string[];
  /** Gemini API キーで動かす（false なら保存済みの Google ログイン） */
  apiKey: boolean;
}

/**
 * agy 自身の権限の設定（一時 HOME の settings.json。API キーでも Google ログインでも同じものを書く）。
 * - agentMode を書かないと、使える環境では auto（作業場所の外も読める）になるので default を明示する
 * - 作業場所の外のファイルには触らせない（allowNonWorkspaceAccess。既定も off だが明示する）
 * - 書き込み・コマンド・URL・MCP は deny（deny はどのモードでも効く）。道具も渡していないので二重の止め
 * {"modelProvider":"gemini"} は API キーで動かすときの公式の設定
 */
export function agySettings(apiKey: boolean): Record<string, unknown> {
  return {
    ...(apiKey ? { modelProvider: 'gemini' } : {}),
    agentMode: 'default',
    toolPermission: 'request-review',
    allowNonWorkspaceAccess: false,
    enableTerminalSandbox: false,
    permissions: {
      allow: [],
      ask: [],
      deny: ['write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'],
    },
  };
}

/** 一時 HOME に設定と専用エージェントを書く */
export async function prepareAgyHome(paths: AgyHome, profile: AgyProfile): Promise<void> {
  for (const dir of [paths.home, paths.tmp, paths.work, paths.settingsDir, paths.agentsDir])
    await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(join(paths.settingsDir, 'settings.json'), JSON.stringify(agySettings(profile.apiKey)) + '\n', {
    mode: 0o600,
  });
  await writeFile(join(paths.agentsDir, `${AGY_AGENT}.md`), agentDefinition(profile.systemPrompt, profile.tools), {
    mode: 0o600,
  });
}
