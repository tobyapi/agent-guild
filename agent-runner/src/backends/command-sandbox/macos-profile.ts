import { dirname } from 'node:path';
import { BackendError } from '../types.ts';

const SYSTEM_READS = [
  '/System/Library',
  '/System/iOSSupport/System/Library',
  '/usr/bin',
  '/usr/sbin',
  '/usr/lib',
  '/usr/libexec',
  '/usr/share',
  '/bin',
  '/sbin',
  '/private/var/db/dyld',
];

function literal(path: string): string {
  if ([...path].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
    throw new BackendError('bad_request', 'Seatbelt には制御文字を含まないパスを指定してください');
  return JSON.stringify(path);
}

const subpaths = (paths: readonly string[]) => paths.map((path) => `(subpath ${literal(path)})`).join(' ');

function parentsOf(paths: readonly string[]): Set<string> {
  const parents = new Set<string>();
  for (const path of paths) {
    for (let parent = dirname(path); parent !== dirname(parent); parent = dirname(parent)) parents.add(parent);
  }
  return parents;
}

export interface SeatbeltGrants {
  readable: readonly string[];
  writable: readonly string[];
  workingDirectory?: string;
  /** Ollama の従来の広い書き込み許可から管理領域を除外する。 */
  protectedState?: string;
  denied?: readonly string[];
  /** Ollama の既存のファイル道具は、書き込み先へのパス解決にもメタデータが必要。 */
  metadataEverywhere?: boolean;
}

/** 通信・fork・Mach サービスは既定拒否のまま。許可は正規化済みの場所にだけ与える。 */
export function macosProfile(grants: SeatbeltGrants): string {
  const reads = [...new Set([...grants.readable, ...SYSTEM_READS])];
  const rules = [
    '(version 1)',
    '(deny default)',
    '(allow signal (target same-sandbox))',
    '(allow sysctl-read)',
    '(allow file-read-metadata (literal "/"))',
    // macOS 27.2 のプロセス起動は / 自体の読み取りを必要とする。
    '(allow file-read-data (literal "/"))',
    // /bin/sh のシェル選択に必要な読み取りだけを許可する。
    '(allow file-read* (subpath "/private/var/select"))',
    `(allow file-read* ${subpaths(reads)})`,
    `(allow process-exec ${subpaths(reads)})`,
    '(allow file-read* file-write* (literal "/dev/null"))',
  ];
  if (grants.metadataEverywhere) rules.push('(allow file-read-metadata)');
  else {
    const metadata = parentsOf([...reads, ...grants.writable, '/dev/null']);
    if (grants.workingDirectory) metadata.add(grants.workingDirectory);
    rules.push(`(allow file-read-metadata ${[...metadata].map((p) => `(literal ${literal(p)})`).join(' ')})`);
  }
  if (grants.writable.length) rules.push(`(allow file-write* ${subpaths(grants.writable)})`);
  rules.push(...protectedStateRules(grants.protectedState));
  if (grants.denied?.length)
    rules.push(`(deny file-read* file-read-metadata file-write* process-exec ${subpaths(grants.denied)})`);
  return rules.join('\n');
}

function protectedStateRules(state?: string): string[] {
  if (!state) return [];
  const rules: string[] = [];
  rules.push(`(deny file-write* (subpath ${literal(state)}))`);
  for (const dir of parentsOf([state])) rules.push(`(deny file-write-unlink (literal ${literal(dir)}))`);
  return rules;
}
