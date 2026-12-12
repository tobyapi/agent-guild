import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';

type Owner = { pid: number; startedAt: number };
type Status = 'missing' | 'running' | 'reused' | 'unknown';

// Node が記録したプロセス開始時刻（Unix ms）。作成のたびに別プロセスを起動しない。
export const currentOwner: Owner = { pid: process.pid, startedAt: Math.trunc(performance.timeOrigin) };

export function parseOwner(text: string): Owner | null {
  const data: unknown = JSON.parse(text);
  if (typeof data !== 'object' || !data) return null;
  const { pid, startedAt } = data as Partial<Owner>;
  if (!pid || !Number.isInteger(pid) || pid < 1 || pid > 0x7fff_ffff) return null;
  if (!startedAt || !Number.isSafeInteger(startedAt) || startedAt < 1) return null;
  return { pid, startedAt };
}

// 24時間経過した印の PID が他プロセスで生きているときだけ、OS の開始時刻を調べる。
async function processStart(pid: number): Promise<number> {
  const run = promisify(execFile);
  const options = { timeout: 3000, windowsHide: true, maxBuffer: 1024 };
  if (process.platform === 'win32') {
    const SystemRoot = process.env.SystemRoot ?? 'C:\\Windows';
    const exe = join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const query =
      '([DateTimeOffset][Diagnostics.Process]::GetProcessById([int]$env:OWNER_PID).StartTime).ToUnixTimeMilliseconds()';
    const { stdout } = await run(exe, ['-NoProfile', '-NonInteractive', '-Command', query], {
      ...options,
      env: { SystemRoot, OWNER_PID: String(pid) },
    });
    return Number(stdout.trim());
  }
  const { stdout } = await run('/bin/ps', ['-p', String(pid), '-o', 'lstart='], {
    ...options,
    env: { LC_ALL: 'C', TZ: 'UTC' },
  });
  return Date.parse(stdout.trim() + ' UTC');
}

export async function ownerStatus(owner: Owner): Promise<Status> {
  if (owner.pid === currentOwner.pid) return owner.startedAt === currentOwner.startedAt ? 'running' : 'reused';
  try {
    process.kill(owner.pid, 0); // シグナルを送らず存在だけを照会する。
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH' ? 'missing' : 'unknown';
  }
  const start = await processStart(owner.pid).catch(() => NaN);
  if (!Number.isSafeInteger(start) || start <= 0) return 'unknown';
  // OS での起動は Node の初期化より先。記録より後なら PID が再利用された。どちらも残す。
  return start > owner.startedAt ? 'reused' : 'running';
}
