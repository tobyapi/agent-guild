// @vitest-environment jsdom
// 複製: 役割の決まらない人（タグが空・役割表にないタグ）も画面だけで保存でき、権限は元の人より広がらない。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyRuntimeSnapshot, currentActivityRevision } from '@/features/runtime';

import { applyLanguage } from '@/shared/i18n';
import { backendInfo } from '@/shared/lib/backends.test-support';
import { WINDOWS_BASH_OPTION } from '@/shared/lib/permissionPolicy';
import { PERMISSION_ORDER } from '@/shared/lib/permissions';
import { checkTags } from '@/shared/lib/tags';
import type { Agent, AgentInput, BackendInfo, RoleName } from '@/shared/types/domain';
import { agentsApi } from '../api';
import { agentFixture, allCapabilities, TEMPLATES } from '../model/fixtures.test-support';
import { applyAgentsSnapshot, closeAgentEditor, openAgentDuplicate } from '../store';
import { AgentEditorDialog } from './AgentEditorDialog';

const all = { ...allCapabilities, readAnywhere: true };
const none = Object.fromEntries(PERMISSION_ORDER.map((key) => [key, false])) as typeof all;
const readOnly = { ...none, readFiles: true };

const plainClaude = backendInfo({ id: 'claude', label: 'Claude', capabilities: all });
/** Windows の申告: Claude はコマンドに同意が要り、Codex は「外も読む」とコマンドを止められない */
const windowsClaude: BackendInfo = {
  ...plainClaude,
  options: [{ key: WINDOWS_BASH_OPTION, type: 'boolean', label: 'Bash', description: '', choices: [], default: false }],
};
const windowsCodex = backendInfo({
  id: 'codex',
  label: 'Codex',
  capabilities: all,
  requiredPermissions: ['readFiles', 'skills'],
  unrestricted: ['readAnywhere', 'runCommands'],
});

function duplicate(source: Agent, role: RoleName | null = null, backends: BackendInfo[] = [plainClaude]) {
  applyAgentsSnapshot([source], TEMPLATES);
  applyRuntimeSnapshot(
    {
      runtime: { state: 'ready', message: '' },
      backends,
      activity: { activities: [], queues: [] },
    },
    currentActivityRevision(),
  );
  openAgentDuplicate(source, role);
  render(<AgentEditorDialog channels={[]} onOpenSkillLibrarySettings={() => {}} />);
}

/** ［作成］を押して、保存に渡った入力を返す */
async function submit(): Promise<AgentInput> {
  const create = vi.spyOn(agentsApi, 'create').mockReturnValue(new Promise(() => {}));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '作成' }));
    await Promise.resolve();
  });
  expect(create).toHaveBeenCalledTimes(1);
  const input = create.mock.calls[0]![0];
  expect(checkTags(input.tags), '保存で断られないタグ').toBeNull();
  return input;
}

const granted = (input: AgentInput) => PERMISSION_ORDER.filter((key) => input.permissions?.[key]);
const card = (name: RegExp) => screen.getByRole('radio', { name });
const openPermissions = () => fireEvent.click(screen.getByRole('tab', { name: /AI と権限/ }));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  applyLanguage('ja');
});
afterEach(() => {
  cleanup();
  closeAgentEditor();
  applyAgentsSnapshot([], []);
  vi.restoreAllMocks();
});

describe('役割の決まらない人の複製', () => {
  it.each([
    ['タグが空', []],
    ['役割表にないタグ', ['見習い']],
    ['いまの入力規則に合わないタグ', ['#古い タグ', '作業者']],
  ])('%s: 役割なしで開き、そのまま保存できる', async (_, tags) => {
    duplicate(agentFixture({ tags, permissions: all }));
    for (const { label } of TEMPLATES) {
      expect(card(new RegExp(label)).getAttribute('aria-checked'), label).toBe('false');
    }
    const input = await submit();
    expect(input.tags).toEqual([]);
    expect(granted(input)).toEqual(['readFiles', 'skills']);
  });

  it('元の人が持たない権限は、役割なしの初期値にあっても付けない', async () => {
    duplicate(agentFixture({ tags: [], permissions: { ...none, webSearch: true } }));
    expect(granted(await submit())).toEqual([]);
  });

  it('役割カードを選んで保存でき、権限は元の人の範囲のまま', async () => {
    duplicate(agentFixture({ tags: ['#古い タグ'], permissions: readOnly }));
    fireEvent.click(card(/作業者/));
    const input = await submit();
    expect(input.tags).toEqual(['作業者']);
    expect(granted(input)).toEqual(['readFiles']);
  });
});

describe('役割のある人の複製', () => {
  it('その役割の初期値のうち、元の人も持つものだけにする', async () => {
    duplicate(agentFixture({ tags: [], permissions: readOnly }), 'role-worker');
    expect(card(/作業者/).getAttribute('aria-checked')).toBe('true');
    expect(granted(await submit())).toEqual(['readFiles']);
  });

  it('元の人が明示してオフにした権限は、明示したまま引き継ぐ', async () => {
    const permissions = { ...all, webSearch: false };
    duplicate(agentFixture({ permissions, explicitPermissions: ['webSearch', 'webFetch'] }));
    const input = await submit();
    expect(input.permissions?.webSearch).toBe(false);
    expect(input.explicitPermissions).toEqual(['webSearch']);
  });

  it('権限のスイッチを自分でオンにした分と、「役割の初期値に戻す」では広げられる', async () => {
    duplicate(agentFixture({ permissions: readOnly }));
    openPermissions();
    fireEvent.click(screen.getByRole('switch', { name: 'Web 検索' }));
    expect(granted(await submit())).toEqual(['webSearch', 'readFiles']);
    vi.restoreAllMocks();
    cleanup();

    duplicate(agentFixture({ permissions: readOnly }));
    openPermissions();
    fireEvent.click(screen.getByRole('button', { name: '役割の初期値に戻す' }));
    const worker = TEMPLATES.find((template) => template.id === 'worker')!;
    expect((await submit()).permissions).toEqual(worker.defaults.permissions);
  });
});

describe('明示してオフにした権限のある人の複製', () => {
  const windows = [windowsCodex, windowsClaude];
  const insideOnly = { permissions: { ...all, readAnywhere: false }, explicitPermissions: ['readAnywhere' as const] };

  it('開いた直後に、そのオフを守れず実行を断る AI を選ばない', async () => {
    duplicate(agentFixture(insideOnly), null, windows);
    const input = await submit();
    expect(input).toMatchObject({ backend: 'claude', explicitPermissions: ['readAnywhere'] });
    expect(input.permissions).toMatchObject({ readAnywhere: false, runCommands: true });
  });

  it.each([/作業者/, /レビュアー/])('役割カード %s を選び直しても、実行を断る AI を選ばない', async (name) => {
    duplicate(agentFixture({ ...insideOnly, tags: [] }), null, windows);
    fireEvent.click(card(name));
    expect(await submit()).toMatchObject({ backend: 'claude', explicitPermissions: ['readAnywhere'] });
  });

  it('役割カードの選び直しでは、役割の初期値でなく、残る権限に合う AI を選ぶ', async () => {
    duplicate(agentFixture({ permissions: readOnly }), null, [windowsClaude, backendInfo({ id: 'other' })]);
    fireEvent.click(card(/作業者/));
    const input = await submit();
    expect(granted(input)).toEqual(['readFiles']);
    expect(input.backend).toBe('claude');
  });

  it('役割を選び直すと、権限は新しい役割の初期値と元の人の範囲に収まり、オフの印は残る', async () => {
    const source = { permissions: { ...all, webSearch: false }, explicitPermissions: ['webSearch' as const] };
    duplicate(agentFixture(source));
    fireEvent.click(card(/レビュアー/));
    const input = await submit();
    const initial = TEMPLATES.find((template) => template.id === 'expert')!.defaults.permissions;
    expect(input.permissions).toEqual({ ...initial, webSearch: false });
    expect(input.explicitPermissions).toEqual(['webSearch']);
  });

  it('この画面でスイッチを操作した後は、役割を選び直しても権限を変えない', async () => {
    duplicate(agentFixture(insideOnly));
    openPermissions();
    fireEvent.click(screen.getByRole('switch', { name: 'Web 検索' }));
    fireEvent.click(screen.getByRole('tab', { name: /基本/ }));
    fireEvent.click(card(/レビュアー/));
    const input = await submit();
    const worker = TEMPLATES.find((template) => template.id === 'worker')!;
    expect(input.permissions).toEqual({ ...worker.defaults.permissions, webSearch: false, readAnywhere: false });
    expect(input.explicitPermissions).toEqual(['webSearch', 'readAnywhere']);
  });

  it('オフを守れる AI が1つもなければ、準備済みの AI を選び、実行できないことを「AI と権限」に出す', async () => {
    duplicate(agentFixture(insideOnly), null, [windowsCodex]);
    openPermissions();
    expect(screen.getAllByRole('note').some((note) => /Codex/.test(note.textContent ?? ''))).toBe(true);
    expect((await submit()).backend).toBe('codex');
  });
});
