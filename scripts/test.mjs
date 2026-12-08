import { spawnSync } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { isAbsolute, parse } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLED_NODE_DIR, hostTarget, stagedNodePath } from './stage-node.mjs';

const SETUP = 'Run node scripts/stage-node.mjs or set GUILD_NODE to the absolute path to official Node.js 22.';

function selectNode() {
  const requested = process.env.GUILD_NODE;
  if (requested !== undefined) {
    if (!isAbsolute(requested) || (process.platform === 'win32' && parse(requested).root.length === 1))
      throw new Error(`GUILD_NODE must be an absolute path. ${SETUP}`);
    try {
      if (!statSync(requested).isFile()) throw new Error('expected an executable file');
      accessSync(requested, constants.X_OK);
    } catch (error) {
      throw new Error(`GUILD_NODE cannot be executed (${requested}): ${error.message}`, { cause: error });
    }
    return requested;
  }

  const target = hostTarget();
  const staged = target && stagedNodePath(BUNDLED_NODE_DIR, target);
  const metadata = staged && statSync(staged, { throwIfNoEntry: false });
  if (metadata) {
    try {
      if (!metadata.isFile()) throw new Error('expected an executable file');
      accessSync(staged, constants.X_OK);
    } catch (error) {
      throw new Error(`Could not execute the staged Node.js (${staged}): ${error.message}. ${SETUP}`, { cause: error });
    }
    return staged;
  }

  console.warn(`Official Node.js has not been staged. Using node from PATH. ${SETUP}`);
  return process.execPath;
}

async function checkSeatbeltNode(node) {
  if (process.platform !== 'darwin') return;
  const { seatbeltAvailable } = await import('../agent-runner/src/backends/command-sandbox/macos-seatbelt.ts');
  if (!seatbeltAvailable()) return;

  const { macosProfile } = await import('../agent-runner/src/backends/command-sandbox/macos-profile.ts');
  const { runSeatbeltProcess } = await import('../agent-runner/src/backends/command-sandbox/macos-process.ts');
  const executable = realpathSync(node);
  const profile = macosProfile({ readable: [executable], writable: [], metadataEverywhere: true });
  const result = await runSeatbeltProcess(profile, '/', executable, ['--no-addons', '--version'], '/var/empty', {
    signal: new AbortController().signal,
    timeoutMs: 5_000,
    outputLimit: 32_768,
    node: true,
  });
  if (!result.startsWith('exit=0\n'))
    throw new Error(`Node.js could not start inside macOS Seatbelt. ${SETUP}\n${result.trim()}`);
}

try {
  const node = selectNode();
  await checkSeatbeltNode(node);
  const vitest = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url));
  const result = spawnSync(node, [vitest, 'run', ...process.argv.slice(2)], { stdio: 'inherit' });
  if (result.error) throw new Error(`Could not run ${node}: ${result.error.message}. ${SETUP}`);
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
