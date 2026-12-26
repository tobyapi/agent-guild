// @vitest-environment jsdom
// 複製: 役割の決まらない人（タグが空・役割表にないタグ）も画面だけで保存でき、権限は元の人より広がらない。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyRuntimeSnapshot, currentActivityRevision } from '@/features/runtime';

import { applyLanguage } from '@/shared/i18n';
import { backendInfo } from '@/shared/lib/backends.test-support';
import { PERMISSION_ORDER } from '@/shared/lib/permissions';
import { checkTags } from '@/shared/lib/tags';
import type { Agent, AgentInput, RoleName } from '@/shared/types/domain';
import { agentsApi } from '../api';
import { agentFixture, allCapabilities, TEMPLATES } from '../model/fixtures.test-support';
import { applyAgentsSnapshot, closeAgentEditor, openAgentDuplicate } from '../store';
import { AgentEditorDialog } from './AgentEditorDialog';

const all = { ...allCapabilities, readAnywhere: true };
const none = Object.fromEntries(PERMISSION_ORDER.map((key) => [key, false])) as typeof all;
const readOnly = { ...none, readFiles: true };

function duplicate(source: Agent, role: RoleName | null = null) {
  applyAgentsSnapshot([source], TEMPLATES);
  applyRuntimeSnapshot(
    {
      runtime: { state: 'ready', message: '' },
      backends: [backendInfo({ id: 'claude', label: 'Claude', capabilities: all })],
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
