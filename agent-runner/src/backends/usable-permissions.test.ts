// 権限は役割で決まり、どのバックエンドにも同じものが届く。ランナーはその中で、バックエンドが守って使える操作だけを
// アダプタに渡す。許可を足さないこと・絞ったあとは各アダプタが守れる組み合わせになっていることを、全部の組み合わせで確かめる。
import { describe, expect, it } from 'vitest';
import cases from '../../../contracts/behavior/role-permissions.json' with { type: 'json' };
import snapshot from '../../../contracts/ipc/snapshot.json' with { type: 'json' };
import type { BackendDescriptor } from './types.ts';
import type { PermissionKey, Permissions } from '../protocol.ts';
import { unenforceableReason as claudeReason } from './claude/rules.ts';
import { validatePermissions as validateOllama } from './ollama/policy.ts';
import { createBuiltinRegistry } from './registry.ts';
import { pretendMacOS, runRequest } from './run.test-support.ts';
import { brokenRule, usablePermissions, usableRequest } from './types.ts';

// Ollama の道具は macOS だけで有効になる（共有の実例も macOS での値）
pretendMacOS();

const KEYS: PermissionKey[] = [
  'webSearch',
  'webFetch',
  'readFiles',
  'readAnywhere',
  'writeFiles',
  'writeAnywhere',
  'runCommands',
  'skills',
];
const EVERY_GRANT: Permissions[] = Array.from(
  { length: 2 ** KEYS.length },
  (_, mask) => Object.fromEntries(KEYS.map((key, bit) => [key, Boolean(mask & (1 << bit))])) as Permissions,
);
const BACKENDS = ['claude', 'codex', 'grok', 'muse', 'ollama', 'deepseek', 'gemini'];
const info = (id: string) => createBuiltinRegistry().find(id)!.info();

describe('役割の権限と、バックエンドで使える操作（Rust・画面と共有の実例）', () => {
  it.each(cases)('$name', (example) => {
    const descriptor = snapshot.backends.find((backend) => backend.id === example.backend)! as BackendDescriptor;
    expect(usablePermissions(example.permissions, descriptor, true)).toEqual(example.usable);
  });
  it('発案者を Grok に渡すと、許可された書き込みと隔離コマンドも使える', () => {
    const granted = cases.find((example) => example.tags[0] === '発案者')!.permissions;
    const backend = info('grok');
    const usable = usablePermissions(granted, backend);
    expect(usable).toEqual(granted);
    expect(brokenRule(backend.permissionRules, usable)).toBeUndefined();
    expect(backend.leakRisks.some((risk) => risk.length > 0 && risk.every((key) => usable[key]))).toBe(true);
  });

  it('同じ役割の権限は、どのバックエンドの実例でも同じ', () => {
    for (const example of cases) {
      const same = cases.filter((other) => JSON.stringify(other.tags) === JSON.stringify(example.tags));
      for (const other of same) expect(other.permissions).toEqual(example.permissions);
    }
  });
});

describe.each(BACKENDS)('%s: 256 通りの権限のどれを渡されても', (id) => {
  it('許可を足さず、申告した規則を満たす組み合わせに絞る（2回絞っても同じ）', () => {
    const backend = info(id);
    for (const granted of EVERY_GRANT) {
      const usable = usablePermissions(granted, backend);
      for (const key of KEYS) {
        expect(usable[key] && !granted[key], `${key} を足さない`).toBe(false);
        expect(usable[key] && !backend.capabilities[key], `道具がない ${key} は使わない`).toBe(false);
      }
      expect(brokenRule(backend.permissionRules, usable)).toBeUndefined();
      expect(usable.readAnywhere && !usable.readFiles).toBe(false);
      expect(usable.writeAnywhere && !usable.writeFiles).toBe(false);
      expect(usablePermissions(usable, backend)).toEqual(usable);
    }
  });

  it('依頼のほかの項目は変えず、元の依頼も書き換えない', () => {
    const request = { ...runRequest(id), permissions: EVERY_GRANT[EVERY_GRANT.length - 1]! };
    const before = structuredClone(request);
    const narrowed = usableRequest(request, info(id));
    expect(request).toEqual(before);
    expect({ ...narrowed, permissions: request.permissions }).toEqual(request);
  });
});

// このテストでは Windows の隔離（MXC）を確かめていないので、コマンドは使えない扱いになる（使える PC での申告は ollama/windows-command.test.ts）
describe('Ollama は、隔離できない PC ではコマンドと PC 全体への書き込みを使わない', () => {
  const worker = cases.find((example) => example.name === '作業者 / ollama')!;
  const usableOn = (platform: NodeJS.Platform) => {
    const original = process.platform;
    Object.defineProperty(process, 'platform', { value: platform });
    try {
      return usableRequest(
        { ...runRequest('ollama'), permissions: worker.permissions, options: { enableTools: true } },
        info('ollama'),
      ).permissions;
    } finally {
      Object.defineProperty(process, 'platform', { value: original });
    }
  };

  it.each(['win32', 'linux'] as const)('%s: ファイルの読み書きとスキルだけを使う（権限は同じ）', (platform) => {
    expect(usableOn(platform)).toEqual({
      ...worker.usable,
      writeAnywhere: false,
      runCommands: false,
    });
    expect(usableOn(platform)).toMatchObject({ readFiles: true, writeFiles: true, skills: true });
  });

  it('macOS では Seatbelt の中で、コマンドと PC 全体への書き込みも使う', () => {
    expect(usableOn('darwin')).toEqual(worker.permissions);
    expect(worker.usable).toMatchObject({ writeAnywhere: true, runCommands: true });
  });
});

describe('絞ったあとの権限は、各アダプタが守れる', () => {
  it('Claude: 隔離が使える Mac でコマンドが読み取りと独立する', () => {
    const backend = info('claude');
    for (const granted of EVERY_GRANT) {
      const usable = usablePermissions(granted, backend);
      expect(claudeReason(usable)).toBeNull();
      expect(usable.runCommands).toBe(granted.runCommands);
    }
  });

  it.each(['codex', 'muse'])('%s: Mac で読み取り・スキル・コマンドを個々にオフにできる', (id) => {
    const backend = info(id);
    expect(backend.requiredPermissions).toEqual([]);
    expect(backend.unrestricted).toEqual([]);
    for (const granted of EVERY_GRANT) {
      const usable = usablePermissions(granted, backend);
      expect([usable.readFiles, usable.skills, usable.runCommands]).toEqual([
        granted.readFiles,
        granted.skills,
        granted.runCommands,
      ]);
    }
  });

  it('Ollama: Mac で各設定を適用した組み合わせを起動できる', () => {
    for (const granted of EVERY_GRANT) {
      const request = usableRequest({ ...runRequest('ollama'), permissions: granted }, info('ollama'));
      expect(() => validateOllama(request)).not.toThrow();
    }
  });
});
