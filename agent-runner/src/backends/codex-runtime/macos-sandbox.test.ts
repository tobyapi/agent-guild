// Mac の app-server 経路（Muse と、コマンドを許していない Codex）は読み取り専用（起動時の検査・内蔵の道具・起動フラグ）。
// コマンドを許した Codex は SDK 経路で動く（macos-route.test.ts）。
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Permissions } from '../../protocol.ts';
import { runRequest } from '../run.test-support.ts';
import type { CodexProvider } from '../codex-runtime.ts';
import { appServerArgs, writeChatCatalog } from './macos-config.ts';
import { expectedSandbox, MAC_CHAT_SANDBOX } from './macos-turn.ts';

const NONE: Permissions = {
  webSearch: false,
  webFetch: false,
  readFiles: false,
  readAnywhere: false,
  writeFiles: false,
  writeAnywhere: false,
  runCommands: false,
  skills: false,
};
const WORKER: Permissions = {
  ...NONE,
  webSearch: true,
  webFetch: true,
  readFiles: true,
  writeFiles: true,
  runCommands: true,
  skills: true,
};

describe('expectedSandbox（起動時の検査）', () => {
  it('読み取り専用・通信なしの応答だけを受け付ける', () => {
    expect(MAC_CHAT_SANDBOX).toBe('read-only');
    expect(expectedSandbox({ type: 'readOnly', networkAccess: false })).toBe(true);
    expect(expectedSandbox({ type: 'readOnly', networkAccess: true })).toBe(false);
    expect(
      expectedSandbox({
        type: 'workspaceWrite',
        writableRoots: [],
        networkAccess: false,
        excludeTmpdirEnvVar: true,
        excludeSlashTmp: true,
      }),
    ).toBe(false);
    expect(expectedSandbox({ type: 'dangerFullAccess' })).toBe(false);
    expect(expectedSandbox(null)).toBe(false);
  });
});

describe('内蔵の道具と起動フラグ', () => {
  it('モデルの一覧では、内蔵シェルと apply_patch をいつも無効にする', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'guild-mac-catalog-'));
    try {
      const model = await writeChatCatalog(dir, 'codex', 'gpt-fixture', {}, new AbortController().signal);
      expect(model).toBe('gpt-fixture');
      const catalog = JSON.parse(await readFile(join(dir, 'chat-model.json'), 'utf8')) as {
        models: Record<string, unknown>[];
      };
      expect(catalog.models[0]).toMatchObject({ shell_type: 'disabled', apply_patch_tool_type: null });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  const provider = { config: {} } as unknown as CodexProvider;
  const args = (permissions: Permissions) =>
    appServerArgs('/tmp/home/chat', { ...runRequest('codex'), permissions }, provider);

  it('スキルと作業場の指示を CLI に自動で読み込ませない', () => {
    for (const permissions of [NONE, WORKER]) {
      const flags = args(permissions);
      for (const setting of [
        'features.skip_host_skill_discovery=true',
        'skills.bundled.enabled=false',
        'skills.include_instructions=false',
        'project_doc_max_bytes=0',
      ]) {
        const key = setting.split('=')[0];
        expect(flags.filter((flag) => flag.startsWith(`${key}=`))).toEqual([setting]);
      }
    }
  });

  it('書き込み・コマンドの許可が渡っても、内蔵シェルは無効のまま。秘密らしい環境変数は渡さない', () => {
    for (const permissions of [NONE, WORKER]) {
      expect(args(permissions)).toContain('features.shell_tool=false');
      expect(args(permissions)).not.toContain('features.shell_tool=true');
      expect(args(permissions)).toContain('features.unified_exec=false');
      expect(args(permissions)).toContain('cli_auth_credentials_store="file"');
    }
    expect(args(WORKER).some((flag) => flag.startsWith('shell_environment_policy.exclude=['))).toBe(true);
  });
});
