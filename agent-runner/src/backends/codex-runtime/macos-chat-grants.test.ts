import { expect, it } from 'vitest';
import { expectCommandRequest, expectReadOnlyRequest } from './macos-chat.test-support.ts';

const command = { type: 'function', name: 'exec_command' };
const read = { type: 'function', name: 'read_file' };
function sdk(description: string, role = 'developer') {
  const exec = { type: 'custom', name: 'exec', description };
  const functions = { type: 'namespace', name: 'functions', tools: [exec] };
  return {
    input: [{ type: 'additional_tools', role, tools: [functions] }, { text: 'skills_instructions' }],
  };
}
const allowed = sdk('declare const tools: { exec_command(args: {}) }');

it('コマンド許可時は直接の宣言と functions.exec 内の宣言を認め、例文だけでは通さない', () => {
  expectCommandRequest({ tools: [command], input: [] });
  expectCommandRequest(allowed);
  expect(() => expectCommandRequest(sdk('for example await tools.exec_command(...)'))).toThrow();
});

it('別の道具の後に宣言した exec_command も認め、入れ子や宣言外の例は拒む', () => {
  expectCommandRequest(sdk('declare const tools: { wait(args: { id: string }): void; exec_command(args: {}) }'));
  expect(() => expectCommandRequest(sdk('declare const tools: { wait(args: { exec_command(): void }) }'))).toThrow();
  expect(() => expectCommandRequest(sdk('declare const tools: { wait() }\nawait tools.exec_command()'))).toThrow();
});

it('SDK に宣言がなければ失敗し、エラーには道具の種類と名前だけを載せる', () => {
  expect(() => expectCommandRequest({ input: [] })).toThrow('SDK tools []');
  const check = () => expectCommandRequest(sdk('PRIVATE_DESCRIPTION'));
  expect(check).toThrow('SDK tools [namespace/functions[custom/exec]]');
  expect(check).not.toThrow(/PRIVATE_DESCRIPTION|skills_instructions/);
});

it('developer 以外の additional_tools はコマンド宣言があっても拒む', () => {
  expect(() => expectCommandRequest(sdk('declare const tools: { exec_command(args: {}) }', 'user'))).toThrow(
    'additional_tools role',
  );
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
