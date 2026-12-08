import { spawnSync } from 'node:child_process';
import { macosProfile } from './macos-profile.ts';

export const SEATBELT = '/usr/bin/sandbox-exec';

export function seatbeltEnv(home: string): NodeJS.ProcessEnv {
  return { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home, TMPDIR: home, LANG: 'en_US.UTF-8' };
}

let available: boolean | undefined;

/** Positive control through the same shell, default-deny policy and clean environment as a role command. */
export function seatbeltAvailable(): boolean {
  if (available === undefined) {
    const profile = macosProfile({ readable: [], writable: [] });
    const result = spawnSync(SEATBELT, ['-p', profile, '/bin/sh', '-c', 'printf guild-seatbelt-ready'], {
      cwd: '/',
      env: seatbeltEnv('/var/empty'),
      encoding: 'utf8',
      timeout: 2_000,
      killSignal: 'SIGKILL',
    });
    available = result.status === 0 && result.stdout === 'guild-seatbelt-ready';
  }
  return available;
}
