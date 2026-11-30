// 更新署名鍵を、依存コードが動くビルドから隔離する workflow の境界。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/build.yml', import.meta.url), 'utf8');
const packageLock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'));
const bundleConfig = JSON.parse(
  readFileSync(new URL('../../src-tauri/tauri.bundle.conf.json', import.meta.url), 'utf8'),
);
const buildJob = workflow.match(/\n {2}build:\n[\s\S]*?(?=\n {2}sign:\n)/)?.[0] ?? '';
const signJob = workflow.match(/\n {2}sign:\n[\s\S]*?(?=\n {2}manifest:\n)/)?.[0] ?? '';

const integrityHex = (name) => {
  const integrity = packageLock.packages[`node_modules/${name}`].integrity;
  return Buffer.from(integrity.replace('sha512-', ''), 'base64').toString('hex');
};

test('依存コードを動かす build ジョブには更新署名鍵を渡さない', () => {
  assert.match(buildJob, /npm run bundle/);
  assert.match(bundleConfig.build.beforeBuildCommand, /scripts\/stage-runner\.mjs/);
  assert.doesNotMatch(buildJob, /TAURI_SIGNING_PRIVATE_KEY/);
  assert.doesNotMatch(buildJob, /tauri signer sign/);
});

test('sign ジョブは固定した signer と検査済みのビルド成果だけを使う', () => {
  assert.match(signJob, /sha256sum --check SHA256SUMS/);
  assert.match(signJob, new RegExp(`TAURI_CLI_SHA512: ${integrityHex('@tauri-apps/cli')}`));
  assert.match(signJob, new RegExp(`TAURI_LINUX_SHA512: ${integrityHex('@tauri-apps/cli-linux-x64-gnu')}`));
  assert.match(signJob, /signer sign --password/);
  assert.doesNotMatch(signJob, /actions\/checkout|npm (?:ci|install|rebuild|run)|stage-runner|import\(/);
});
