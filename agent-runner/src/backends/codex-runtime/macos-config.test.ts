import { expect, it } from 'vitest';
import { verifiedVersion } from './macos-config.ts';

it.each(['0.167.0', '0.172.0', '0.177.0', '0.177.3', '0.178.0', '0.200.1', '1.0.0'])('accepts Codex CLI %s', (v) => {
  expect(verifiedVersion(v)).toBe(true);
});

it.each(['', '0.163.0', '0.169.1', '0.172.1', '0.176.9', '0.177.0-alpha.1', '0.177', 'v0.177.0', '0.177.0 '])(
  'rejects Codex CLI %j',
  (v) => {
    expect(verifiedVersion(v)).toBe(false);
  },
);
