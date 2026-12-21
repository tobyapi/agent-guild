// agy の Google ログイン。Windows は agy acp --login（端末でのログイン）を新しい窓で開き、閉じるまで待つ。
// ログイン情報は agy が OS の資格情報マネージャー（macOS はキーチェーン）に保存する（Antigravity のアプリとも共有される）。

import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { BackendError, type LoginContext } from '../types.ts';
import { t } from './texts.ts';

/** アプリからログインを始められるか（ログインの窓を開けるのは Windows だけ） */
export const canLogin = (platform: NodeJS.Platform = process.platform): boolean => platform === 'win32';

/**
 * 保存済みの Google ログインを使えるか。Windows は資格情報マネージャー、macOS はキーチェーン
 * （一時 HOME にキーチェーンの場所へのリンクを置いて読ませる: keychain.ts）。
 * macOS ではアプリからログインは始めない（Antigravity のアプリか、ターミナルの agy でログインする）
 */
export const usesSavedLogin = (platform: NodeJS.Platform = process.platform): boolean =>
  platform === 'win32' || platform === 'darwin';

/** cmd.exe に渡す引数。start /wait で新しい窓に agy acp --login を開き、閉じるまで待つ。/s で外側の引用符を外す */
export function loginArguments(executable: string): string {
  return `/d /s /c "start "Antigravity" /wait "${executable}" acp --login"`;
}

/** ログインの窓を開き、閉じるまで待つ。成否はここでは決めない（呼び出し側が閉じたあとの状態を確かめる） */
export function openLoginWindow(executable: string, { signal }: LoginContext): Promise<void> {
  if (executable.includes('"')) return Promise.reject(new BackendError('internal', 'agy: invalid executable path'));
  return new Promise((resolve, reject) => {
    // cmd 自身の窓は出さない（start が agy の窓を新しく開く）
    const child = spawn('cmd.exe', [loginArguments(executable)], {
      cwd: homedir(),
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
    const close = (): void => {
      // start で開いた agy の窓ごと閉じる
      if (child.pid !== undefined)
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    };
    signal.addEventListener('abort', close, { once: true });
    child.once('error', (error) => {
      signal.removeEventListener('abort', close);
      reject(new BackendError('internal', t('loginWindowFailed', { reason: error.message })));
    });
    child.once('exit', () => {
      signal.removeEventListener('abort', close);
      resolve();
    });
  });
}
