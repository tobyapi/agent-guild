// 信頼モード（コマンドの通信）の隔離の設定: プロキシだけに通す network の形・プロキシの環境変数・Rust の道具の場所。
// 組み立ての本体は ./policy.ts、プロキシは ./egress-proxy.ts、判定は ./role-command.ts。

import { join, resolve } from 'node:path';
import type { JsonObject } from '../../line-parser.ts';
import { BackendError } from '../types.ts';

/** コマンドの通信。proxyUrl は `http://127.0.0.1:<ポート>`（IP で書く。localhost にしない） */
export type CommandNetwork = { mode: 'off' } | { mode: 'proxy'; proxyUrl: string };

/** プロキシの URL として受け付ける形（ループバックの IPv4 とポートだけ） */
const PROXY_URL = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/;

/** 隔離の中の道具にプロキシを使わせる環境変数（大文字と小文字の両方を読む道具があるため4つ。NO_PROXY は渡さない） */
export function proxyEnv(proxyUrl: string): Record<string, string> {
  if (!PROXY_URL.test(proxyUrl)) throw new BackendError('internal', 'プロキシの URL が正しくありません');
  return { HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, https_proxy: proxyUrl, http_proxy: proxyUrl };
}

/** 名前の大文字小文字を区別せずに環境変数を読む（空白だけの値はないものとする） */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = Object.entries(env)
    .find(([key]) => key.toUpperCase() === name)?.[1]
    ?.trim();
  return value ? value : undefined;
}

/** 信頼モードで Rust の道具に使わせる場所（どれも絶対パス。実在するかは呼び出し側が確かめる） */
export interface DevToolPaths {
  /** 利用者の toolchain（読み取り専用で見せ、RUSTUP_HOME に渡す） */
  rustupHome: string;
  /** 隔離の中の CARGO_HOME（作業場所の中。実行をまたいで残る。管理領域は毎回消えるので使わない） */
  cargoHome: string;
  /** 利用者の cargo の資格情報（中身だけでなく名前も見せない） */
  cargoCredentials: string[];
}

export function devToolPaths(env: NodeJS.ProcessEnv, workspace: string): DevToolPaths {
  const profile = envValue(env, 'USERPROFILE') ?? '';
  const userCargo = resolve(envValue(env, 'CARGO_HOME') ?? join(profile, '.cargo'));
  return {
    rustupHome: resolve(envValue(env, 'RUSTUP_HOME') ?? join(profile, '.rustup')),
    cargoHome: join(workspace, '.cargo-home'),
    cargoCredentials: [join(userCargo, 'credentials.toml'), join(userCargo, 'credentials')],
  };
}

/**
 * 通信の設定（MXC の契約 1.0.0）。off は今までどおりすべて拒否。proxy は、外への直接の通信は拒否のまま、
 * ランナーのプロキシ（ループバック）にだけ通す。この PC のプロキシは身元なし（パッケージ化していない）なので、
 * ingress.default と hostLoopback の allow が要る（それでもホストのループバックでつながるのはプロキシのポートだけ。
 * T0 で確かめた形で、SDK の約束ではないので command-sandbox.test.ts で見張る）。capabilities は手で足さない
 */
export function networkConfig(network: CommandNetwork | undefined): {
  network: JsonObject;
  runtimeConfig?: JsonObject;
} {
  if (network?.mode !== 'proxy') return { network: { egress: { default: 'deny' } } };
  proxyEnv(network.proxyUrl);
  return {
    network: { egress: { default: 'deny' }, ingress: { default: 'allow', hostLoopback: 'allow' } },
    runtimeConfig: { networkProxy: network.proxyUrl },
  };
}
