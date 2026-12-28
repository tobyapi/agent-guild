import { describe, expect, it } from 'vitest';
import search from '../../../contracts/behavior/search-provider.json';
import bashOption from '../../../contracts/behavior/windows-bash.json';
import { backendInfo } from './backends.test-support';
import snapshot from '../../../contracts/ipc/snapshot.json';
import cases from '../../../contracts/behavior/role-permissions.json';
import type { AgentTemplate, BackendInfo } from '@/shared/types/domain';
import { leakRisk, permissionRuleProblem } from './permissions';
import {
  modelPermissions,
  rolePermissions,
  supportedPermissions,
  unrestrictedPermissions,
  unusablePermissions,
  WINDOWS_BASH_OPTION,
} from './permissionPolicy';

it('Windows の Bash は役割の許可と追加の同意が両方そろったときだけ使えると表示する', () => {
  const { key } = bashOption;
  expect(WINDOWS_BASH_OPTION).toBe(key);
  const backend = backendInfo({
    id: 'claude',
    options: [{ ...bashOption, type: 'boolean' }],
  });
  for (const consent of [undefined, false, 'true', true]) {
    const options = { [key]: consent };
    expect(modelPermissions(backend.capabilities, backend, '', options).runCommands).toBe(consent === true);
    expect(unusablePermissions(backend.capabilities, backend, '', options)).toEqual(
      consent === true ? [] : [{ key: 'runCommands', reason: bashOption.description }],
    );
  }
  const denied = { ...backend.capabilities, runCommands: false };
  expect(modelPermissions(denied, backend, '', { [key]: true }).runCommands).toBe(false);
});

it.each([true, false])('Windows の Bash が使える間だけオフの4項目を制限できないと示す（legacy=%s）', (legacy) => {
  const backend = backendInfo({
    id: 'claude',
    options: [{ ...bashOption, type: 'boolean' }],
    permissionRules: [{ when: 'runCommands', requires: ['readFiles', 'readAnywhere'] }],
  });
  const disabled = { webSearch: false, webFetch: false, writeFiles: false, writeAnywhere: false };
  const grants = { ...backend.capabilities, ...disabled };
  for (const consent of [undefined, false, 'true', true]) {
    for (const off of [null, 'readAnywhere', 'readFiles', 'runCommands'] as const) {
      const p = off === null ? grants : { ...grants, [off]: false };
      const usable = modelPermissions(p, backend, '', { [bashOption.key]: consent }, legacy);
      const exposed = unrestrictedPermissions(p, backend, usable, legacy);
      expect(exposed).toEqual(consent === true && !off ? ['webSearch', 'webFetch', 'writeFiles', 'writeAnywhere'] : []);
      expect(usable).toMatchObject(disabled);
    }
  }
  expect(unrestrictedPermissions(grants, { ...backend, options: [] }, grants, legacy)).toEqual([]);
  const withFetch = { ...grants, webFetch: true };
  expect(unrestrictedPermissions(withFetch, backend, withFetch, legacy)).toEqual([
    'webSearch',
    'writeFiles',
    'writeAnywhere',
  ]);
  const withWeb = { ...withFetch, webSearch: true };
  expect(unrestrictedPermissions(withWeb, backend, withWeb, legacy)).toEqual(['writeFiles', 'writeAnywhere']);
});

it('外への書き込みに伴う外部読み取りの注意は旧設定に限る', () => {
  const backend = backendInfo({ legacyReadWithOutsideWrite: true });
  const p = { ...backend.capabilities, readAnywhere: false };
  expect(unrestrictedPermissions(p, backend, p, true)).toEqual(['readAnywhere']);
  expect(unrestrictedPermissions(p, backend, p, false)).toEqual([]);
});

it('applies the saved search destination to the permission shown in the editor', () => {
  const backend = backendInfo({ options: [{ ...search.option, type: 'select' }] });
  for (const { choice, grant, usable } of search.cases) {
    const permissions = { ...backend.capabilities, webSearch: grant };
    const options = choice === null ? {} : { searchProvider: choice };
    expect(modelPermissions(permissions, backend, '', options).webSearch).toBe(usable);
    const reasons = unusablePermissions(permissions, backend, '', options);
    expect(reasons.some(({ key }) => key === 'webSearch')).toBe(grant && !usable);
  }
});

describe('役割で決まる権限と、バックエンドで使える操作（Rust・ランナーと共有の実例）', () => {
  const templates = snapshot.templates as AgentTemplate[];
  /** レビュアーの権限に Web を足した人（いまは無い発案者の保存値と同じ組み合わせ） */
  const withWeb = () => ({ ...rolePermissions(templates, ['レビュアー']), webSearch: true, webFetch: true });
  for (const example of cases)
    it(example.name, () => {
      const backend = snapshot.backends.find((item) => item.id === example.backend) as BackendInfo;
      const permissions = rolePermissions(templates, example.tags);
      expect(permissions).toEqual(example.permissions);
      expect(supportedPermissions(permissions, backend, true)).toEqual(example.usable);
    });
  it('権限は役割だけで決まり、どのバックエンドの実例でも同じ', () => {
    for (const example of cases) {
      const same = cases.filter((other) => JSON.stringify(other.tags) === JSON.stringify(example.tags));
      expect(new Set(same.map((other) => other.backend)).size).toBe(same.length);
      for (const other of same) expect(other.permissions).toEqual(example.permissions);
    }
  });
  it('Web も許したレビュアーの Web は Claude と Codex で使えるが、Claude のコマンドは使えない', () => {
    const permissions = withWeb();
    const claude = snapshot.backends.find((item) => item.id === 'claude') as BackendInfo;
    const codex = snapshot.backends.find((item) => item.id === 'codex') as BackendInfo;
    const usableClaude = supportedPermissions(permissions, claude);
    expect(usableClaude).toMatchObject({ webSearch: true, webFetch: true, readAnywhere: true, runCommands: false });
    expect(permissionRuleProblem(claude, permissions)).toBeNull();
    expect(permissionRuleProblem(claude, usableClaude)).toBeNull();
    // 外も読めるので、Web 閲覧とそろって Claude でも持ち出せる形として知らせる
    expect(leakRisk(claude, usableClaude)).toBeTruthy();
    const usableCodex = supportedPermissions(permissions, codex);
    expect(usableCodex).toEqual(permissions);
    expect(permissionRuleProblem(codex, usableCodex)).toBeNull();
    expect(leakRisk(codex, usableCodex)).toBeTruthy();
  });
  it('使わない操作には理由を付け、権限を増やす案内はしない', () => {
    const claude = snapshot.backends.find((item) => item.id === 'claude') as BackendInfo;
    const expert = rolePermissions(templates, ['レビュアー']);
    const unusable = unusablePermissions(expert, claude, '', {});
    expect(unusable.map((item) => item.key)).toEqual(['runCommands']);
    expect(unusable[0]?.reason).toContain('Claudeには、この操作の道具がありません');
    // 作業者は外の読み取りも許すので、外への書き込みの前提（readAnywhere）を満たす。使わないのはコマンドだけ
    const workerOnClaude = unusablePermissions(rolePermissions(templates, ['作業者']), claude, '', {});
    expect(workerOnClaude.map((item) => item.key)).toEqual(['runCommands']);
    expect(unusablePermissions(expert, undefined, '', {})).toEqual([]);
    const ollama = snapshot.backends.find((item) => item.id === 'ollama') as BackendInfo;
    const model = ollama.models.find((item) => item.tools)?.id ?? ollama.defaultModel;
    const idle = unusablePermissions(expert, ollama, model, {});
    expect(idle.map((item) => item.key)).toContain('readFiles');
    expect(idle.find((item) => item.key === 'readFiles')?.reason).toContain('道具の利用を有効にする');
    expect(idle.find((item) => item.key === 'readAnywhere')?.reason).toContain('道具がありません');
  });
  it('役割で許可していないのに止められない操作を、バックエンドの申告から挙げる', () => {
    const codex = snapshot.backends.find((item) => item.id === 'codex') as BackendInfo;
    const claude = snapshot.backends.find((item) => item.id === 'claude') as BackendInfo;
    // 外の読み取りも許していれば、Codex で制限できない操作は残らない
    expect(unrestrictedPermissions(withWeb(), codex)).toEqual([]);
    // 書き込みを許していなければ Codex は read-only で動くので、書き込みは止められる操作に入らない
    expect(unrestrictedPermissions(rolePermissions(templates, []), codex)).toEqual(['readAnywhere', 'runCommands']);
    expect(unrestrictedPermissions(rolePermissions(templates, ['レビュアー']), codex)).toEqual([]);
    expect(unrestrictedPermissions(rolePermissions(templates, ['作業者']), codex)).toEqual([]);
    expect(unrestrictedPermissions(withWeb(), claude)).toEqual([]);
    expect(unrestrictedPermissions(withWeb(), undefined)).toEqual([]);
  });
  it('依存が連鎖していても、許可範囲を拡大せず解決する', () => {
    const backend = {
      ...snapshot.backends[0],
      permissionRules: [
        { when: 'writeAnywhere', requires: ['writeFiles'] },
        { when: 'writeFiles', requires: ['runCommands'] },
      ],
    } as BackendInfo;
    const permissions = { ...rolePermissions(templates, ['作業者']), runCommands: false };
    const resolved = supportedPermissions(permissions, backend);
    expect(resolved).toMatchObject({ writeAnywhere: false, writeFiles: false, runCommands: false });
    expect(permissions.writeAnywhere).toBe(true);
  });
});

it('道具の利用を切り替えるバックエンドは、有効化と対応モデルがそろったときだけ役割の権限を使う', async () => {
  const { modelPermissions } = await import('./permissionPolicy');
  const permissions = rolePermissions(snapshot.templates as AgentTemplate[], ['作業者']);
  const backend: BackendInfo = {
    ...(snapshot.backends[0] as BackendInfo),
    id: 'local',
    toolsOption: 'enableTools',
    capabilities: permissions,
    models: [{ id: 'tools', label: 'tools', description: '', efforts: [], defaultEffort: null, tools: true }],
    defaultModel: 'tools',
  };
  // 切り替えのないバックエンドは、設定にかかわらず役割の権限どおり
  const always = { ...backend, toolsOption: null };
  expect(modelPermissions(permissions, always, 'unknown', {})).toEqual(supportedPermissions(permissions, always));
  expect(Object.values(modelPermissions(permissions, backend, '', {})).every((value) => !value)).toBe(true);
  expect(modelPermissions(permissions, backend, '', { enableTools: true })).toEqual(
    supportedPermissions(permissions, backend),
  );
  expect(
    Object.values(modelPermissions(permissions, backend, 'unknown', { enableTools: true })).every((value) => !value),
  ).toBe(true);
});
