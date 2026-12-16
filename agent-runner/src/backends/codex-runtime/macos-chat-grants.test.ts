import { expect, it } from 'vitest';
import { expectCommandRequest, expectReadOnlyRequest } from './macos-chat.test-support.ts';

const command = { type: 'function', name: 'exec_command' };
const read = { type: 'function', name: 'read_file' };
function sdk(description: string) {
  const exec = { type: 'custom', name: 'exec', description };
  const functions = { type: 'namespace', name: 'functions', tools: [exec] };
  return {
    input: [{ type: 'additional_tools', role: 'developer', tools: [functions] }, { text: 'skills_instructions' }],
  };
}
const allowed = sdk('declare const tools: { exec_command(args: {}) }');

it('コマンド許可時は直接の宣言と functions.exec 内の宣言を認め、例文だけでは通さない', () => {
  expectCommandRequest({ tools: [command], input: [] });
  expectCommandRequest(allowed);
  expect(() => expectCommandRequest(sdk('for example await tools.exec_command(...)'))).toThrow();
});

it('SDK の宣言にアプリの道具が混ざった場合や作業場の指示を読み込んだ場合は失敗する', () => {
  expect(() => expectCommandRequest({ ...allowed, tools: [read] })).toThrow();
  expect(() => expectCommandRequest({ tools: [command], input: ['WORKSPACE_DISCOVERY_SENTINEL'] })).toThrow();
});

it('読み取り専用では内蔵コマンド・追加ツール・スキル指示・作業場の指示をそれぞれ拒む', () => {
  expectReadOnlyRequest({ tools: [read], input: [] });
  expect(() => expectReadOnlyRequest({ tools: [read, command], input: [] })).toThrow();
  for (const item of [...allowed.input, 'WORKSPACE_DISCOVERY_SENTINEL']) {
    expect(() => expectReadOnlyRequest({ tools: [read], input: [item] })).toThrow();
  }
});
