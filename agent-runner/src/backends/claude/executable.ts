// 使う Claude Code の実行ファイル。利用者の環境に入っているものを使う（配布版のアプリには同梱しない）:
// 環境変数 GUILD_CLAUDE_PATH > PATH の claude（Windows の npm の claude.cmd なら、そのパッケージの bin/claude.exe か cli.js）>
// よく入れる場所（公式のインストーラーの ~/.local/bin など）> SDK の同梱（開発中に node_modules にあるときだけ）。
// ただし開発中に SDK の同梱のほうが新しければ同梱を使う（古い Claude Code は新しいモデルを一覧に出さない。
// 例: 2.1.319 の opus は Opus 5.5、SDK 0.3.358 の同梱の 2.1.358 では Opus 5.6）。

import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { findInDirs, isFile, overridePath, pathDirs } from '../executables.ts';
import { t } from './texts/index.ts';

/** 見つからないときの案内 */
export const claudeNotFound = (): string => t('notFound');

export interface ClaudeLookup {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  /** どこにもないとき、または利用者のものより新しいときに使う、SDK の同梱のもの（開発時だけある） */
  bundled?: () => string | null;
  /** 実行ファイルの版（「2.1.358 (Claude Code)」の形）。わからなければ null */
  version?: (executable: string) => string | null;
}

/** Claude Code の実行ファイル（.js なら SDK が node で動かす）。見つからなければ null */
export function findClaude(lookup: ClaudeLookup = {}): string | null {
  const env = lookup.env ?? process.env;
  const override = overridePath(env.GUILD_CLAUDE_PATH);
  if (override !== undefined) return override;
  const installed = installedClaude(env, lookup.platform ?? process.platform, lookup.home ?? homedir());
  const bundled = (lookup.bundled ?? bundledClaude)();
  if (installed === null || bundled === null) return installed ?? bundled;
  const version = lookup.version ?? claudeVersion;
  return isNewerVersion(version(bundled), version(installed)) ? bundled : installed;
}

/** 利用者の環境に入っている Claude Code（PATH > npm のパッケージ > よく入れる場所） */
export function installedClaude(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string | null {
  const names = [platform === 'win32' ? 'claude.exe' : 'claude'];
  return findInDirs(pathDirs(env), names) ?? npmCli(env, platform) ?? findInDirs(commonDirs(platform, home), names);
}

/** a が b より新しい版か（どちらかが読めなければ false = 利用者のものを使う） */
export function isNewerVersion(a: string | null, b: string | null): boolean {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (left === null || right === null) return false;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i]! > right[i]!;
  }
  return false;
}

function parseVersion(text: string | null): number[] | null {
  const match = text === null ? null : /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? match.slice(1).map(Number) : null;
}

/** 版の控え（実行ファイルの場所と更新時刻ごと。更新されたら聞き直す） */
const versions = new Map<string, string | null>();

/** 控えを捨てる（更新のあと。npm のファイルの更新時刻は版が変わっても同じなので、時刻だけでは気づけない） */
export const forgetClaudeVersions = (): void => versions.clear();

/** claude --version の出力（.js なら node で動かす）。動かなければ null */
function claudeVersion(executable: string): string | null {
  let key: string;
  try {
    key = `${executable}|${statSync(executable).mtimeMs}`;
  } catch {
    return null;
  }
  if (versions.has(key)) return versions.get(key) ?? null;
  const [file, ...args] = executable.endsWith('.js') ? [process.execPath, executable] : [executable];
  let version: string | null;
  try {
    version = execFileSync(file, [...args, '--version'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    version = null;
  }
  versions.set(key, version);
  return version;
}

/** Windows の npm のグローバルな claude.cmd の隣にある、パッケージの実行ファイル（いまの版は bin/claude.exe、古い版は cli.js） */
function npmCli(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | null {
  const shim = platform === 'win32' ? findInDirs(pathDirs(env), ['claude.cmd']) : null;
  if (shim === null) return null;
  const root = join(dirname(shim), 'node_modules', '@anthropic-ai', 'claude-code');
  return [join(root, 'bin', 'claude.exe'), join(root, 'cli.js')].find(isFile) ?? null;
}

/** PATH になくても見る、Claude Code をよく入れる場所 */
function commonDirs(platform: NodeJS.Platform, home: string): string[] {
  const local = join(home, '.local', 'bin');
  return platform === 'win32'
    ? [local]
    : [local, join(home, '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin'];
}

/** SDK の OS ごとのパッケージに同梱された Claude Code（開発中に node_modules にあるときだけ） */
export function bundledClaude(platform: string = process.platform, arch: string = process.arch): string | null {
  try {
    const manifest = createRequire(import.meta.url).resolve(
      `@anthropic-ai/claude-agent-sdk-${platform}-${arch}/package.json`,
    );
    const path = join(dirname(manifest), platform === 'win32' ? 'claude.exe' : 'claude');
    return isFile(path) ? path : null;
  } catch {
    return null;
  }
}
