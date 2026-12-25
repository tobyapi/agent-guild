// `agy usage --json`（モデルは呼ばない読み取りだけのコマンド）を、会話の実行（agy.ts）と同じ渡し方で起動する:
// 実行ごとの一時 HOME（利用者の ~/.gemini は使わない）。キーがあればこの子プロセスだけに渡し、なければ保存済みの
// Google ログイン（Windows は資格情報マネージャー、macOS はキーチェーンへのリンク: keychain.ts）を agy が読む。
// 一時 HOME は読み終えたら消す。キーは出力・エラーの文面から伏せる。

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorMessage } from '../../log.ts';
import type { QuotaReading } from '../../protocol-quota.ts';
import { emptyReading, redact } from '../../quota/units.ts';
import { agyEnv, agyHome, prepareAgyHome } from './config.ts';
import { releaseLoginKeychain, shareLoginKeychain } from './keychain.ts';
import { agyEnvelopes, agyErrorText, parseAgyUsage } from './usage.ts';

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 512 * 1024;

interface Output {
  stdout: string;
  stderr: string;
  failed: Error | null;
}

function run(executable: string, env: Record<string, string>, cwd: string, signal: AbortSignal): Promise<Output> {
  return new Promise((resolve) => {
    execFile(
      executable,
      ['usage', '--json'],
      { env, cwd, signal, timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT, encoding: 'utf8', windowsHide: true },
      (error, stdout, stderr) => resolve({ stdout, stderr, failed: error }),
    );
  });
}

export interface AgyUsageTarget {
  executable: string;
  /** Gemini API キー（null なら保存済みの Google ログイン） */
  key: string | null;
  account: string;
}

/** 読めなかったときの状態。Google の案内では API キーは usage の対象外なので、キーで読めなければ「この方式では取れない」 */
const failureState = (key: string | null, reason: string): QuotaReading['state'] =>
  key !== null ? 'unsupported' : /log ?in|sign ?in|credential|auth/i.test(reason) ? 'needs_auth' : 'error';

export async function readAgyUsage(target: AgyUsageTarget, signal: AbortSignal): Promise<QuotaReading> {
  const { key, account } = target;
  const secrets = key ? [key] : [];
  const paths = agyHome(await mkdtemp(join(tmpdir(), 'agent-guild-agy-usage-')));
  try {
    await prepareAgyHome(paths, { systemPrompt: '', tools: [], apiKey: key !== null });
    if (key === null) await shareLoginKeychain(paths);
    const output = await run(target.executable, agyEnv(paths, key), paths.work, signal);
    signal.throwIfAborted();
    const envelopes = agyEnvelopes(output.stdout);
    for (const envelope of envelopes) {
      const reading = parseAgyUsage(envelope, account, Date.now());
      if (reading) return reading;
    }
    const reason = agyErrorText(envelopes) ?? (output.failed ? errorMessage(output.failed) : output.stderr.trim());
    return emptyReading('agy', account, failureState(key, reason), redact(reason, secrets));
  } finally {
    await releaseLoginKeychain(paths).catch(() => undefined);
    await rm(paths.home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
