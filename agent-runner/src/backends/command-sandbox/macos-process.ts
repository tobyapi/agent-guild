import { spawn } from 'node:child_process';
import { BackendError } from '../types.ts';
import { SEATBELT, seatbeltEnv } from './macos-seatbelt.ts';
import type { SandboxRunOptions } from '../command-sandbox.ts';

export function runSeatbeltProcess(
  profile: string,
  workspace: string,
  executable: string,
  args: string[],
  home: string,
  options: Pick<SandboxRunOptions, 'signal' | 'timeoutMs' | 'outputLimit'> & { node?: boolean },
  input = '',
): Promise<string> {
  const { signal, timeoutMs, outputLimit } = options;
  signal.throwIfAborted();
  return new Promise((resolveResult, reject) => {
    const child = spawn(SEATBELT, ['-p', profile, executable, ...args], {
      cwd: workspace,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      // 親のトークン・プロキシ・シェル起動設定を渡さない。
      env: { ...seatbeltEnv(home), PWD: workspace },
    });
    let output = Buffer.alloc(0);
    let failure: Error | undefined;
    // fork は許可しないので、sandbox-exec が exec した同じ PID を直接終了する。
    const stop = (error: Error) => {
      if (failure) return;
      failure = error;
      child.kill('SIGKILL');
    };
    const abort = () => stop(new BackendError('cancelled', '中断しました'));
    const timer = setTimeout(() => {
      stop(new BackendError('internal', `道具の実行が${timeoutMs / 1000}秒を超えました`));
    }, timeoutMs);
    signal.addEventListener('abort', abort, { once: true });
    const collect = (data: Buffer) => {
      if (failure) return;
      if (output.length + data.length > outputLimit) {
        stop(new BackendError('internal', `道具の出力が${outputLimit / 1024}KiBを超えました`));
      } else output = Buffer.concat([output, data]);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.stdin.on('error', () => {
      /* 子プロセスの失敗は close で報告 */
    });
    child.on('error', (error) => {
      failure = error;
    });
    child.on('close', (code, killedBy) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      const text = output.toString('utf8');
      if (failure) reject(failure);
      else if (options.node && killedBy === 'SIGABRT' && /^dyld(?:\[\d+\])?: Library not loaded:/m.test(text))
        reject(
          new BackendError(
            'internal',
            'Node.js could not load a dynamic library inside macOS Seatbelt. Use official Node.js 22. Run node scripts/stage-node.mjs or set GUILD_NODE to the absolute path to official Node.js 22.',
          ),
        );
      else resolveResult(`exit=${code}\n${text}`);
    });
    child.stdin.end(input);
    if (signal.aborted) abort();
  });
}
