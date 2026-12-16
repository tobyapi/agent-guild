// agy（Antigravity CLI）を ACP で起動するための設定: 実行ファイルの場所・引数・環境変数・専用エージェントの定義。
// 呼び出し方は scripts/agy-sandbox-boundary-probe.py と .github/workflows/agy-*.yml に合わせる。
// 初版は会話だけ: agy 自身の道具とコマンドは使わせない（agy の囲いの効き方を確かめるまで。docs/releases の次の版）。

import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { findInDirs, overridePath, pathDirs } from '../executables.ts';

/** 実行ファイルの指定（テスト・利用者の上書き用） */
export const AGY_PATH_ENV = 'GUILD_AGY_PATH';
/** API キーの環境変数（Gemini API キー。設定画面で保存したものを優先する） */
export const AGY_KEY_ENV = 'GEMINI_API_KEY';
/** ACP の認証方式（API キー）。OAuth とキーチェーンは使わない */
export const AGY_AUTH_METHOD = 'gemini-api-key';
/** 専用エージェントの名前 */
export const AGY_AGENT = 'guild-chat';

/** agy を探す: GUILD_AGY_PATH → PATH → ~/.local/bin。見つからなければ null */
export function findAgy(env: NodeJS.ProcessEnv = process.env): string | null {
  const override = overridePath(env[AGY_PATH_ENV]);
  if (override !== undefined) return override;
  return findInDirs([...pathDirs(env), join(homedir(), '.local', 'bin')], ['agy']);
}

/** 1回の実行のための場所（stateDir の下。利用者の ~/.gemini は使わない） */
export interface AgyHome {
  home: string;
  geminiDir: string;
  appDataDir: string;
  tmp: string;
}

export function agyHome(stateDir: string): AgyHome {
  const home = join(stateDir, 'agy-home');
  const geminiDir = join(home, '.gemini', 'guild');
  return { home, geminiDir, appDataDir: join(geminiDir, 'app-data'), tmp: join(home, 'tmp') };
}

/** agy acp の引数（ログ・テレメトリ・既定のカスタマイズを切り、専用エージェントで動かす） */
export function agyArgs(paths: AgyHome): string[] {
  return [
    'acp',
    '--disable-telemetry',
    '--log-file',
    '/dev/null',
    '--include-default-customizations=false',
    '--gemini-dir',
    relative(paths.home, paths.geminiDir),
    '--app-data-dir',
    relative(paths.geminiDir, paths.appDataDir),
    '--agent',
    AGY_AGENT,
  ];
}

/** agy に渡す環境変数。利用者の環境は継がず、必要なものだけ（キーはこの子プロセスだけに渡す） */
export function agyEnv(paths: AgyHome, key: string, path = '/usr/bin:/bin'): Record<string, string> {
  return {
    HOME: paths.home,
    PATH: path,
    TMPDIR: paths.tmp + '/',
    LANG: 'en_US.UTF-8',
    SHELL: '/bin/sh',
    NO_COLOR: '1',
    AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    [AGY_KEY_ENV]: key,
  };
}

/** 専用エージェントの定義。道具は1つも渡さない。本文はエージェントの人格（システムプロンプト） */
export function agentDefinition(model: string, systemPrompt: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(model)) throw new Error(`invalid agy model: ${model}`);
  return [
    '---',
    `name: ${AGY_AGENT}`,
    'description: AI Guild chat agent.',
    'mainAgent: true',
    'subagent: false',
    `model: ${model}`,
    'tools: []',
    '---',
    systemPrompt,
    '',
  ].join('\n');
}

/** 実行のたびに一時 HOME と設定を作る（{"modelProvider":"gemini"} は workflow の API キー経路と同じ） */
export async function prepareAgyHome(paths: AgyHome, model: string, systemPrompt: string): Promise<void> {
  const agents = join(paths.geminiDir, 'config', 'agents');
  for (const dir of [paths.home, paths.tmp, paths.appDataDir, agents, join(paths.home, '.gemini', 'antigravity-cli')])
    await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(
    join(paths.home, '.gemini', 'antigravity-cli', 'settings.json'),
    JSON.stringify({ modelProvider: 'gemini' }) + '\n',
    { mode: 0o600 },
  );
  await writeFile(join(agents, `${AGY_AGENT}.md`), agentDefinition(model, systemPrompt), { mode: 0o600 });
}
