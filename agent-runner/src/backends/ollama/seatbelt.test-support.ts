import { spawnSync } from 'node:child_process';

// Distinguish a host that rejects nested sandboxes from a regression in our capability detection.
// Other failures of this independent control leave the macOS integration tests enabled.
function nestedSeatbeltDenied(): boolean {
  if (process.platform !== 'darwin') return false;
  const control = spawnSync(
    '/usr/bin/sandbox-exec',
    ['-p', '(version 1)(deny default)(allow process-exec)(allow file-read*)(allow sysctl-read)', '/usr/bin/true'],
    { encoding: 'utf8', env: {}, timeout: 2_000 },
  );
  return control.status === 71 && control.stderr.includes('sandbox_apply: Operation not permitted');
}

export const NESTED_SEATBELT_DENIED = nestedSeatbeltDenied();
export const RUN_SEATBELT_TESTS = process.platform === 'darwin' && !NESTED_SEATBELT_DENIED;
