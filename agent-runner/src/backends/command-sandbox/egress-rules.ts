// 信頼モードのプロキシ（./egress-proxy.ts）の判定規則: 通してよいホスト名と、つないではいけない IP。
// どれも名前解決をしない純粋な関数（照合は名前解決より先に行うため）。

import { BlockList, isIP } from 'node:net';

/** 通してよい宛先（ポートは 443 だけ）。画面からは変えさせない。crates.io（cargo publish）と api.github.com（gh・gist）は入れない */
export const ALLOWED_HOSTS: readonly string[] = Object.freeze([
  'github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'raw.githubusercontent.com',
  'index.crates.io',
  'static.crates.io',
  'static.rust-lang.org',
]);
const ALLOWED = new Set(ALLOWED_HOSTS);

/** つないではいけない IP（ループバック・プライベート・リンクローカル・共有・マルチキャスト・予約など） */
// IPv4 と IPv6 で分ける（1つの BlockList だと、IPv4 の確認に IPv6 の対応付けの範囲が効いてしまう）
const BLOCKED_V4 = new BlockList();
const BLOCKED_V6 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  BLOCKED_V4.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  BLOCKED_V6.addSubnet(net, prefix, 'ipv6');

/** 解決した IP につないではいけないか（IP として読めないもの・IPv4 を対応付けた IPv6 も断る） */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  if (family === 4) return BLOCKED_V4.check(address, 'ipv4');
  return /^(0{0,4}:){0,5}:?ffff:/i.test(address) || BLOCKED_V6.check(address, 'ipv6');
}

/** 照合に使う形（小文字・末尾の `.` を1つ落とす） */
export function normalizeHost(host: string): string {
  const lower = host.toLowerCase();
  return lower.endsWith('.') ? lower.slice(0, -1) : lower;
}

export type ConnectDecision = { ok: true; host: string } | { ok: false; host: string; reason: string };

/** CONNECT の宛先（`host:port`）を、名前解決をせずに判定する */
export function checkConnectTarget(target: string): ConnectDecision {
  const match = /^([^\s:/[\]@]+):(\d{1,5})$/.exec(target);
  if (!match) return { ok: false, host: logHost(target), reason: 'bad target' };
  const host = normalizeHost(match[1]!);
  if (isIP(host) !== 0 || /^[\d.]+$/.test(host) || /^0x/i.test(host)) return { ok: false, host, reason: 'ip address' };
  if (match[2] !== '443') return { ok: false, host, reason: 'port' };
  if (!ALLOWED.has(host)) return { ok: false, host, reason: 'not allowed, no DNS lookup' };
  return { ok: true, host };
}

/** 記録に残すホスト名（ホスト名に使う文字だけ。長さも切る） */
export function logHost(text: string): string {
  const cleaned = text.replace(/[^A-Za-z0-9.\-_:[\]]/g, '').slice(0, 253);
  return cleaned === '' ? '?' : cleaned;
}

/** CONNECT 以外の要求のホスト名（絶対 URL の形か Host ヘッダーから。パスとクエリは使わない） */
export function requestHost(target: string, headers: readonly string[]): string {
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) return logHost(new URL(target).hostname);
  } catch {
    // 読めない URL はヘッダーを見る
  }
  const host =
    headers
      .find((line) => /^host:/i.test(line))
      ?.slice(5)
      .trim() ?? '';
  return logHost(host.replace(/:\d+$/, ''));
}
