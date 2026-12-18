// Grok Build のログイン（Windows）。grok login を新しい窓で開き、閉じるまで待つ。ログイン情報は grok が ~/.grok に保存する。

import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { BackendError, type LoginContext } from '../types.ts';
import { t } from './texts.ts';

/** アプリからログインを始められるか（窓を開く方法を用意しているのは Windows だけ。ほかは端末で grok login を実行する） */
export const canLogin = (platform: NodeJS.Platform = process.platform): boolean => platform === 'win32';

/** cmd.exe に渡す引数。start /wait で新しい窓に grok login を開き、閉じるまで待つ。/s で外側の引用符を外す */
export function loginArguments(executable: string): string {
  return `/d /s /c "start "Grok Build" /wait "${executable}" login"`;
}

/** ログインの窓を開き、閉じるまで待つ。成否はここでは決めない（呼び出し側が閉じたあとの状態を確かめる） */
export function openLoginWindow(executable: string, { signal }: LoginContext): Promise<void> {
  if (executable.includes('"')) return Promise.reject(new BackendError('internal', 'grok: invalid executable path'));
  return new Promise((resolve, reject) => {
    // cmd 自身の窓は出さない（start が grok の窓を新しく開く）
    const child = spawn('cmd.exe', [loginArguments(executable)], {
      cwd: homedir(),
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
    const close = (): void => {
      // start で開いた grok の窓ごと閉じる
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
